require 'open3'
require 'uri'
require 'yaml'

ROOT = File.expand_path('../..', __dir__)
CHART = 'apps/helm'
WORKLOAD_KINDS = %w[Deployment Rollout Job].freeze
WORKLOAD_NAMES = %w[kosmo-api kosmo-web kosmo-worker kosmo-fedify-consumer kosmo-admin kosmo-db-migrate].freeze
PROD_SET = [
  '--set', 'env=prod',
  '--set', "imageDigest=sha256:#{'a' * 64}",
  '--set', 'migration.enabled=true',
  '--set', 'postgres.existingCluster=kosmo-postgres',
].freeze
DEV_SET = ['--set', 'env=dev'].freeze
REPLICA_SET = [
  '--set', 'postgres.replicaSource.destinationPath=s3://byulmaru-cnpg-replica/kosmo-prod/',
  '--set', 'postgres.replicaSource.endpointURL=https://replica.example.invalid',
  '--set', 'postgres.replicaSource.region=ap-chuncheon-1',
].freeze
FCM_SET = [
  '--set', 'worker.fcm.projectId=demo-project',
  '--set', 'worker.fcm.workloadIdentityProvider=projects/1/locations/global/workloadIdentityPools/p/providers/x',
  '--set', 'worker.fcm.serviceAccountEmail=sa@demo-project.iam.gserviceaccount.com',
].freeze
CLIENT_TLS_OFF_PROD = ['--set', 'postgres.clientTls.prod=false'].freeze

def assert(condition, message)
  raise message unless condition
end

def assert_equal(expected, actual, message)
  assert(expected == actual, "#{message}: expected #{expected.inspect}, got #{actual.inspect}")
end

def render(arguments)
  command = ['helm', 'template', 'kosmo', CHART, '--namespace', 'kosmo-test', *arguments]
  # nosemgrep: ruby.lang.security.dangerous-exec.dangerous-exec
  rendered, status = Open3.capture2e(*command, chdir: ROOT)
  assert(status.success?, "Helm failed rendering #{arguments.inspect}: #{rendered}")
  YAML.load_stream(rendered).compact
end

def assert_no_zero_fields(role)
  zero = role.fetch('spec').select { |_, value| value == false || value == [] }.keys
  assert(
    zero.empty?,
    "#{role.dig('metadata', 'name')} spec has zero-value fields #{zero.inspect}: CNPG drops them on first reconcile and Argo CD shows OutOfSync",
  )
end

def docs_of_kind(docs, kind)
  docs.select { |doc| doc['kind'] == kind }
end

def workloads(docs)
  docs.select { |doc| WORKLOAD_KINDS.include?(doc['kind']) && WORKLOAD_NAMES.include?(doc.dig('metadata', 'name')) }
end

def pod_spec(workload)
  workload.fetch('spec').fetch('template').fetch('spec')
end

def env_map(container)
  Array(container['env']).to_h { |entry| [entry['name'], entry['value']] }
end

def tls_env_keys(container)
  env_map(container).keys.select { |name| name.end_with?('TLS_DIR') }
end

def password_secrets(container)
  Array(container['env']).select { |entry| entry['name'].end_with?('PASSWORD') }
    .to_h { |entry| [entry['name'], entry.dig('valueFrom', 'secretKeyRef', 'name')] }
end

def synced_secrets(docs)
  docs_of_kind(docs, 'VaultStaticSecret').map { |secret| secret.dig('spec', 'destination', 'name') }.sort
end

def assert_password_login(docs, label)
  assert_equal(%w[env kosmo-postgres-fedify-queue kosmo-postgres-runtime], synced_secrets(docs), "#{label} synced Secrets")
  workloads(docs).each do |workload|
    pod_spec(workload).fetch('containers').each do |container|
      env = env_map(container)
      expected = { 'PGPASSWORD' => env['PGUSER'] == 'kosmo' ? 'kosmo-postgres-app' : 'kosmo-postgres-runtime' }
      expected['FEDIFY_QUEUE_DATABASE_PASSWORD'] = 'kosmo-postgres-fedify-queue' if env.key?('FEDIFY_QUEUE_DATABASE_URL')
      assert_equal(expected, password_secrets(container), "#{label} #{workload['metadata']['name']} password Secrets")
    end
  end
end

def tls_volumes(pod)
  Array(pod['volumes']).select { |volume| volume['name'].end_with?('-tls') }
end

def tls_expectations(container)
  env = env_map(container)
  expectations = { 'PG_TLS_DIR' => env['PGUSER'] }
  if env.key?('FEDIFY_QUEUE_DATABASE_URL')
    expectations['FEDIFY_QUEUE_DATABASE_TLS_DIR'] = URI.parse(env['FEDIFY_QUEUE_DATABASE_URL']).user
  end
  expectations
end

def assert_client_identity(pod, container, env_key, expected_user, database_roles, cluster_ca_secret, label)
  mount_path = env_map(container).fetch(env_key)
  mount = Array(container['volumeMounts']).find { |item| item['mountPath'] == mount_path && item['readOnly'] == true }
  assert(!mount.nil?, "#{label} #{env_key} has no readOnly mount at #{mount_path}")
  volume = Array(pod['volumes']).find { |item| item['name'] == mount['name'] }
  assert(!volume.nil?, "#{label} mount #{mount['name']} has no volume")
  sources = volume.dig('projected', 'sources')
  cert_secret = sources.map { |source| source.dig('secret', 'name') }.find { |name| name.to_s.end_with?('-client-cert') }
  role = database_roles.find { |candidate| "#{candidate.dig('metadata', 'name')}-client-cert" == cert_secret }
  assert(!role.nil?, "#{label} #{cert_secret} matches no rendered DatabaseRole")
  assert(
    role.dig('spec', 'clientCertificate', 'enabled') == true,
    "#{label} DatabaseRole #{role.dig('metadata', 'name')} clientCertificate.enabled is not true: no client Secret is issued, so the Pod cannot start",
  )
  assert_equal(expected_user, role.dig('spec', 'name'), "#{label} #{env_key} DatabaseRole spec.name")
  cert_source = sources.find { |source| source.dig('secret', 'name') == cert_secret }
  assert_equal(
    [{ 'key' => 'tls.crt', 'path' => 'tls.crt' }, { 'key' => 'tls.key', 'path' => 'tls.key' }],
    cert_source&.dig('secret', 'items'),
    "#{label} client cert items",
  )
  assert_equal(0o440, volume.dig('projected', 'defaultMode'), "#{label} projected defaultMode")
  ca_source = sources.find { |source| source.dig('secret', 'name') == cluster_ca_secret }
  assert_equal([{ 'key' => 'ca.crt', 'path' => 'ca.crt' }], ca_source&.dig('secret', 'items'), "#{label} CA items")
end

def assert_client_tls(environment, docs)
  cluster = docs_of_kind(docs, 'Cluster').first
  assert(!cluster.nil?, "#{environment} render has no Cluster")
  assert_equal(%w[env], synced_secrets(docs), "#{environment} synced Secrets")
  cluster_ca_secret = "#{cluster.dig('metadata', 'name')}-ca"
  database_roles = docs_of_kind(docs, 'DatabaseRole')

  assert_equal(
    WORKLOAD_NAMES.sort,
    workloads(docs).map { |workload| workload['metadata']['name'] }.sort,
    "#{environment} workloads",
  )

  workloads(docs).each do |workload|
    name = workload['metadata']['name']
    pod = pod_spec(workload)
    assert_equal(10001, pod.dig('securityContext', 'fsGroup'), "#{environment} #{name} fsGroup")

    pod.fetch('containers').each do |container|
      label = "#{environment} #{name} #{container['name']}"
      expectations = tls_expectations(container)
      assert_equal(expectations.keys.sort, tls_env_keys(container).sort, "#{label} TLS_DIR env keys")
      assert_equal({}, password_secrets(container), "#{label} password Secrets")
      expectations.each do |env_key, expected_user|
        assert_client_identity(pod, container, env_key, expected_user, database_roles, cluster_ca_secret, label)
      end
    end
  end
end

def developer_roles(docs)
  docs_of_kind(docs, 'DatabaseRole').select { |role| role.dig('metadata', 'name').include?('-postgres-dev-') }
end

def login_roles(docs)
  docs_of_kind(docs, 'DatabaseRole').select { |role| role.dig('spec', 'login') }.map { |role| role.dig('spec', 'name') }
end

def hba_method(pg_hba, tls:, database:, user:)
  rules = Array(pg_hba).map(&:split)
  assert(rules.all? { |rule| rule[3] == 'all' }, "this test only evaluates pg_hba rules for address all: #{rules.inspect}")
  rule = rules.find do |type, databases, users, _address, _method|
    (type == 'host' || (type == 'hostssl' && tls)) &&
      ['all', database].include?(databases) && ['all', user].include?(users)
  end
  rule.nil? ? 'cnpg-default-password' : rule.drop(4).join(' ')
end

defaults_dev = render(DEV_SET)
defaults_prod = render(PROD_SET)
switch_off_prod = render(PROD_SET + CLIENT_TLS_OFF_PROD)
assert_equal(WORKLOAD_NAMES.sort, workloads(switch_off_prod).map { |doc| doc['metadata']['name'] }.sort, 'switch-off prod workloads')
workloads(switch_off_prod).each do |workload|
  name = workload['metadata']['name']
  pod = pod_spec(workload)
  pod.fetch('containers').each do |container|
    assert_equal([], tls_env_keys(container), "switch-off prod #{name} TLS env")
  end
  assert_equal([], tls_volumes(pod).map { |volume| volume['name'] }, "switch-off prod #{name} TLS volumes")
end

assert_password_login(switch_off_prod, 'switch-off prod')
role_password_secrets = docs_of_kind(switch_off_prod, 'DatabaseRole')
  .to_h { |role| [role.dig('spec', 'name'), role.dig('spec', 'passwordSecret', 'name')] }
assert_equal(
  { 'kosmo_runtime' => 'kosmo-postgres-runtime', 'kosmo_fedify_queue' => 'kosmo-postgres-fedify-queue' },
  role_password_secrets.compact,
  'switch-off prod DatabaseRole password Secrets',
)

assert_client_tls('dev default', defaults_dev)
assert_client_tls('prod default', defaults_prod)

prod_fcm = render(PROD_SET + FCM_SET)
assert_client_tls('prod with fcm', prod_fcm)

[defaults_dev, defaults_prod, prod_fcm].each do |docs|
  pooler_hosts = workloads(docs).flat_map do |workload|
    pod_spec(workload).fetch('containers').flat_map do |container|
      env_map(container).values_at('PGHOST', 'PGREADHOST').compact.select { |host| host.include?('-pooler-') }
    end
  end.uniq
  assert(!pooler_hosts.empty?, 'render has no pooler hosts')
  docs_of_kind(docs, 'Cluster').each do |rendered_cluster|
    alt_names = Array(rendered_cluster.dig('spec', 'certificates', 'serverAltDNSNames'))
    pooler_hosts.each do |host|
      assert(alt_names.include?(host), "#{rendered_cluster.dig('metadata', 'name')} serverAltDNSNames lacks #{host}")
    end
  end
end

database_roles = docs_of_kind(prod_fcm, 'DatabaseRole')
owner = database_roles.find { |role| role.dig('metadata', 'name').end_with?('-postgres-owner') }
assert(!owner.nil?, 'owner DatabaseRole is not rendered')
%w[passwordSecret password disablePassword].each do |key|
  assert(!owner.fetch('spec').key?(key), "owner DatabaseRole must not set #{key}")
end

dev_fcm = render(DEV_SET + FCM_SET)

[prod_fcm, dev_fcm].each do |docs|
  docs_of_kind(docs, 'DatabaseRole').each do |role|
    name = role.dig('metadata', 'name')
    assert(!role.fetch('spec').key?('passwordSecret'), "#{name} must not read a password Secret")
    next unless %w[kosmo_api kosmo_worker].include?(role.dig('spec', 'name'))
    assert_no_zero_fields(role)
    assert(!role.fetch('spec').key?('login'), "#{name} must not log in")
    assert_equal(true, role.dig('spec', 'disablePassword'), "#{name} disablePassword")
  end
end

%w[-postgres-owner -postgres-runtime].each do |suffix|
  role = database_roles.find { |candidate| candidate.dig('metadata', 'name').end_with?(suffix) }
  assert(!role.nil?, "#{suffix} DatabaseRole is not rendered")
  assert_no_zero_fields(role)
end

[prod_fcm, dev_fcm].each do |docs|
  docs_of_kind(docs, 'DatabaseRole').each do |role|
    certificate = role.dig('spec', 'clientCertificate')
    next if certificate.nil?
    %w[duration renewBefore].each do |key|
      assert(
        certificate[key].to_s.match?(/\A\d+h0m0s\z/),
        "#{role.dig('metadata', 'name')} clientCertificate.#{key} must be CNPG canonical like 2160h0m0s, got #{certificate[key].inspect}",
      )
    end
  end
end
worker = workloads(dev_fcm).find { |doc| doc['metadata']['name'] == 'kosmo-worker' }
assert(!worker.nil?, 'worker is not rendered with fcm')
worker_pod = pod_spec(worker)
volume_names = Array(worker_pod['volumes']).map { |volume| volume['name'] }
worker_container = worker_pod.fetch('containers').find { |container| container['name'] == 'worker' }
mount_names = Array(worker_container&.dig('volumeMounts')).map { |mount| mount['name'] }
%w[fcm-service-account-token fcm-credentials postgres-runtime-tls postgres-fedify-queue-tls].each do |volume_name|
  assert(volume_names.include?(volume_name), "worker with fcm lacks volume #{volume_name}")
  assert(mount_names.include?(volume_name), "worker with fcm lacks volumeMount #{volume_name}")
end

{ 'dev' => defaults_dev, 'prod' => defaults_prod }.each do |environment, docs|
  cluster = docs_of_kind(docs, 'Cluster').first
  pg_hba = cluster.dig('spec', 'postgresql', 'pg_hba')
  login_roles(docs).product(%w[kosmo kosmo_fedify_queue]).each do |user, database|
    expected = user == 'kosmo_runtime' && database == 'kosmo' ? 'cert map=pooler' : 'cert'
    assert_equal(expected, hba_method(pg_hba, tls: true, database: database, user: user), "#{environment} TLS #{user}@#{database}")
    assert_equal('reject', hba_method(pg_hba, tls: false, database: database, user: user), "#{environment} plaintext #{user}@#{database}")
  end
  assert_equal(
    ['pooler cnpg_pooler_pgbouncer kosmo_runtime'],
    cluster.dig('spec', 'postgresql', 'pg_ident'),
    "#{environment} pooler certificate may only act as kosmo_runtime",
  )
end

[defaults_dev, dev_fcm, defaults_prod, prod_fcm].each do |docs|
  workloads(docs).each do |workload|
    pod_spec(workload).fetch('containers').each do |container|
      env = env_map(container)
      next unless env['PGUSER'] == 'kosmo_runtime'
      hosts = env.values_at('PGHOST', 'PGREADHOST').compact.reject(&:empty?)
      assert(
        hosts.all? { |host| host.include?('-pooler-') },
        "#{workload['metadata']['name']} connects as kosmo_runtime without the pooler: map=pooler rejects its certificate",
      )
      next unless env.key?('FEDIFY_QUEUE_DATABASE_URL')
      queue_host = URI.parse(env['FEDIFY_QUEUE_DATABASE_URL']).host
      assert(
        !queue_host.include?('-pooler-'),
        "#{workload['metadata']['name']} reaches the queue through the pooler: its certificate may only act as kosmo_runtime",
      )
    end
  end
end

{ 'dev' => [defaults_dev, 1], 'prod' => [defaults_prod, 2] }.each do |environment, (docs, pooler_count)|
  poolers = docs_of_kind(docs, 'Pooler')
  assert_equal(pooler_count, poolers.size, "#{environment} Pooler count")
  poolers.each do |pooler|
    name = "#{environment} #{pooler.dig('metadata', 'name')}"
    pgbouncer = pooler.dig('spec', 'pgbouncer')
    assert_equal('verify-full', pgbouncer.dig('parameters', 'client_tls_sslmode'), "#{name} client_tls_sslmode")
    login_roles(docs).product(%w[kosmo kosmo_fedify_queue]).each do |user, database|
      expected = user == 'kosmo_runtime' && database == 'kosmo' ? 'cert' : 'reject'
      assert_equal(expected, hba_method(pgbouncer['pg_hba'], tls: true, database: database, user: user), "#{name} TLS #{user}@#{database}")
      assert_equal('reject', hba_method(pgbouncer['pg_hba'], tls: false, database: database, user: user), "#{name} plaintext #{user}@#{database}")
    end
  end
end

tailscale_host = docs_of_kind(defaults_dev, 'Service')
  .map { |service| service.dig('metadata', 'annotations', 'tailscale.com/hostname') }.compact.first
assert(!tailscale_host.nil?, 'dev has no tailscale database Service')
assert(
  docs_of_kind(defaults_dev, 'Cluster').first.dig('spec', 'certificates', 'serverAltDNSNames').include?(tailscale_host),
  "dev serverAltDNSNames lacks #{tailscale_host}",
)

assert(!developer_roles(defaults_dev).empty?, 'dev has no developer DatabaseRole')
developer_roles(defaults_dev).each do |role|
  name = role.dig('metadata', 'name')
  assert_no_zero_fields(role)
  assert_equal(true, role.dig('spec', 'clientCertificate', 'enabled'), "#{name} clientCertificate.enabled")
  assert_equal(true, role.dig('spec', 'login'), "#{name} login")
  assert_equal(['kosmo'], role.dig('spec', 'inRoles'), "#{name} inRoles")
  assert_equal('delete', role.dig('spec', 'databaseRoleReclaimPolicy'), "#{name} must drop the role: CNPG cannot revoke its certificate")
  assert(!role.fetch('spec').key?('passwordSecret'), "#{name} must not set passwordSecret")
end

[defaults_prod, prod_fcm].each do |docs|
  assert_equal([], developer_roles(docs), 'prod developer DatabaseRoles')
end

standby_docs = render(PROD_SET + REPLICA_SET + ['--set', 'standby=true'])
[switch_off_prod, standby_docs].each do |docs|
  docs_of_kind(docs, 'Cluster').each do |cluster|
    assert(!cluster.dig('spec', 'postgresql').key?('pg_hba'), 'Cluster must accept passwords while apps send no certificate')
  end
  docs_of_kind(docs, 'Pooler').each do |pooler|
    pgbouncer = pooler.dig('spec', 'pgbouncer')
    assert(!pgbouncer.key?('pg_hba'), 'Pooler must accept passwords while apps send no certificate')
    assert(!pgbouncer.fetch('parameters').key?('client_tls_sslmode'), 'Pooler must not require a certificate while apps send none')
  end
end
assert_password_login(standby_docs, 'standby')
workloads(standby_docs).each do |workload|
  name = workload['metadata']['name']
  pod = pod_spec(workload)
  assert_equal([], tls_volumes(pod).map { |volume| volume['name'] }, "#{name} standby TLS volumes")
  pod.fetch('containers').each do |container|
    assert_equal([], tls_env_keys(container), "#{name} standby TLS env")
  end
end

puts 'postgres client TLS tests passed'
