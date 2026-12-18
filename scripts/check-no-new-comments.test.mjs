import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { findNewComments } from './check-no-new-comments.mjs';

function review(before, after, rename) {
  const directory = mkdtempSync(path.join(tmpdir(), 'no-new-comments-'));
  const original = process.cwd();
  const git = (...args) => execFileSync('git', args, { cwd: directory });
  const write = (files) => {
    for (const [name, text] of Object.entries(files)) {
      mkdirSync(path.dirname(path.join(directory, name)), { recursive: true });
      writeFileSync(path.join(directory, name), text);
    }
    git('add', '-A');
    git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'c');
  };
  try {
    git('init', '-q', '-b', 'main');
    write(before);
    git('switch', '-qc', 'feature');
    if (rename) {
      git('mv', ...rename);
    }
    write(after);
    process.chdir(directory);
    return findNewComments('main');
  } finally {
    process.chdir(original);
    rmSync(directory, { recursive: true, force: true });
  }
}

describe('check-no-new-comments', () => {
  it('fails on a new comment in each supported language', () => {
    const files = {
      'a.yaml': 'k: 1 # why\n',
      'a.css': '/* why */\n',
      'a.rb': '# why\n',
    };
    assert.equal(review({ 'x.md': 'x' }, files).length, 3);
  });

  it('passes tool directives, shebangs and version pins', () => {
    const files = {
      'a.rb': '# nosemgrep: rule\n',
      'b.yml': '- uses: a/b@abc # v1.2.3\n',
      'c.sh': '#!/usr/bin/env bash\n',
    };
    assert.deepEqual(review({ 'x.md': 'x' }, files), []);
  });

  it('ignores comment markers inside strings and unsupported files', () => {
    const files = {
      'a.rb': 'puts "a # b"\n',
      'a.sql': '-- why\n',
    };
    assert.deepEqual(review({ 'x.md': 'x' }, files), []);
  });

  it('passes an existing comment that was indented, moved or renamed', () => {
    const before = { 'a.rb': '# keep this\na = 1\n' };
    const after = { 'a.rb': 'def f\n  a = 1\n    # keep this\nend\n' };
    assert.deepEqual(review(before, after), []);
    assert.deepEqual(review(before, { 'b.rb': before['a.rb'] + 'b = 2\n' }, ['a.rb', 'b.rb']), []);
  });

  it('fails on a copy of a comment that exists only in another file', () => {
    const before = { 'a.rb': '# keep this\n', 'b.rb': 'b = 1\n' };
    assert.deepEqual(review(before, { 'b.rb': '# keep this\n' }), ['b.rb:1 # keep this']);
  });
});
