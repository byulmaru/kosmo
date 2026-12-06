import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPOSITORY_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DEFAULT_LEGACY_SNAPSHOT = path.join(REPOSITORY_ROOT, 'scripts/ui-contract-legacy.json');
const DEFAULT_PRIMITIVES_BASELINE = path.join(
  REPOSITORY_ROOT,
  'scripts/ui-primitives-baseline.json',
);

const RAW_PRIMITIVES = new Set([
  'Text',
  'Pressable',
  'TextInput',
  'Modal',
  'Switch',
  'ActivityIndicator',
  'TouchableOpacity',
  'TouchableHighlight',
  'TouchableWithoutFeedback',
]);

// react-native-gesture-handler의 같은 이름 컴포넌트도 화면에서 직접 쓰면 기본 컴포넌트를 우회한다.
const GESTURE_HANDLER_PRIMITIVES = new Set([
  'Pressable',
  'TouchableOpacity',
  'TouchableHighlight',
  'TouchableWithoutFeedback',
  'TextInput',
]);

export const RAW_PRIMITIVE_SOURCES = new Map([
  ['react-native', RAW_PRIMITIVES],
  ['react-native-gesture-handler', GESTURE_HANDLER_PRIMITIVES],
]);

// lucide 아이콘을 JSX로 직접 그리면 Icon 기본 컴포넌트를 우회한다. 아이콘 색과 크기 규칙이 흩어진다.
const LUCIDE_SOURCE = 'lucide-react-native';

const VISUAL_STYLE_KEY =
  /^(?:color|background(?:Color|Image)?|border(?:$|[A-Z])|font(?:$|[A-Z])|shadow(?:$|[A-Z])|opacity$|outline(?:$|[A-Z]))/;

export const COMPONENTS = new Map([
  ['Button', { styleProps: ['style'], alternative: 'Button tone/size props' }],
  [
    'IconButton',
    {
      styleProps: ['style', 'visualStyle'],
      alternative: 'IconButton feedbackTone/visualSize props',
    },
  ],
  ['Avatar', { styleProps: ['style'], alternative: 'Avatar size/elevation props' }],
  ['TextField', { styleProps: ['style'], alternative: 'TextField contract or a UI-only PR' }],
  ['TextArea', { styleProps: ['style'], alternative: 'TextArea contract or a UI-only PR' }],
  [
    'TextInput',
    { styleProps: ['style'], alternative: 'TextInput variant/tone props or a UI-only PR' },
  ],
  ['RadioOption', { styleProps: ['style'], alternative: 'RadioOption contract or a UI-only PR' }],
  [
    'StateView',
    { styleProps: ['actionStyle'], alternative: 'StateView action contract or a UI-only PR' },
  ],
]);

function moduleName(source, filename) {
  const normalized = source.replaceAll('\\', '/');
  const resolved = normalized.startsWith('.')
    ? path.resolve(path.dirname(filename), source).replaceAll('\\', '/')
    : normalized;
  const match =
    resolved.match(
      /(?:^|\/)apps\/app\/src\/components\/ui\/(Avatar|Button|IconButton|TextField|TextInput|RadioGroup|StateView)(?:\.[cm]?[jt]sx?)?$/,
    ) ??
    (normalized.startsWith('@/components/ui/')
      ? normalized.match(
          /(?:^|\/)components\/ui\/(Avatar|Button|IconButton|TextField|TextInput|RadioGroup|StateView)(?:\.[cm]?[jt]sx?)?$/,
        )
      : undefined);
  if (match) {
    return match[1];
  }

  const resolvedIsUiBarrel = /(?:^|\/)apps\/app\/src\/components\/ui(?:\/index)?$/.test(resolved);
  const aliasIsUiBarrel = /^@\/components\/ui(?:\/index)?$/.test(normalized);
  if (resolvedIsUiBarrel || aliasIsUiBarrel) {
    return 'barrel';
  }

  return undefined;
}

function importedName(specifier) {
  if (specifier.type !== 'ImportSpecifier') {
    return undefined;
  }

  return specifier.imported.type === 'Identifier'
    ? specifier.imported.name
    : specifier.imported.value;
}

function isUiOwnerFile(filename) {
  const normalized = path.normalize(filename);
  return normalized.includes(
    `${path.sep}apps${path.sep}app${path.sep}src${path.sep}components${path.sep}ui${path.sep}`,
  );
}

function staticPropertyName(node, computed = false) {
  if (!node) {
    return undefined;
  }

  if (node.type === 'Identifier' && !computed) {
    return node.name;
  }

  if (node.type === 'Literal' && typeof node.value === 'string') {
    return node.value;
  }

  return undefined;
}

function unwrapExpression(node) {
  let current = node;
  while (
    current &&
    (current.type === 'TSAsExpression' ||
      current.type === 'TSTypeAssertion' ||
      current.type === 'TSNonNullExpression' ||
      current.type === 'ChainExpression')
  ) {
    current = current.expression;
  }
  return current;
}

function findVariable(sourceCode, node, name) {
  let scope = sourceCode.getScope(node);
  while (scope) {
    const variable = scope.set.get(name);
    if (variable) {
      return variable;
    }
    scope = scope.upper;
  }
  return undefined;
}

function relativeFileName(filename) {
  return path.relative(REPOSITORY_ROOT, filename).replaceAll(path.sep, '/');
}

function normalizeTokens(sourceCode, node) {
  return sourceCode
    .getTokens(node)
    .map((token) => `${token.type}:${token.value}`)
    .join('|');
}

function legacyKey(file, component, styleProp, property, value) {
  return [file, component, styleProp, property, value].join('::');
}

function loadLegacyEntries(options) {
  if (options.legacySnapshot && typeof options.legacySnapshot === 'object') {
    return options.legacySnapshot.entries ?? {};
  }

  const snapshotPath = options.legacySnapshotPath
    ? path.resolve(REPOSITORY_ROOT, options.legacySnapshotPath)
    : DEFAULT_LEGACY_SNAPSHOT;
  const snapshot = JSON.parse(readFileSync(snapshotPath, 'utf8'));
  return snapshot.entries ?? {};
}

function createRule(context) {
  const sourceCode = context.sourceCode;
  const options = context.options[0] ?? {};
  const legacyEntries = loadLegacyEntries(options);
  const file = relativeFileName(context.filename);
  const seenLegacyEntries = new Map();
  const componentVariables = new WeakMap();
  const namespaceVariables = new WeakMap();
  const resolvingVariables = new Set();

  function resolveVariable(variable) {
    if (!variable || resolvingVariables.has(variable)) {
      return undefined;
    }

    if (componentVariables.has(variable)) {
      return componentVariables.get(variable);
    }

    resolvingVariables.add(variable);
    let component;
    for (const definition of variable.defs ?? []) {
      if (definition.type === 'ImportBinding') {
        const declaration = definition.parent;
        const source = declaration?.source?.value;
        const module =
          typeof source === 'string' ? moduleName(source, context.filename) : undefined;
        if (module && module !== 'barrel') {
          const imported = importedName(definition.node);
          if (imported && COMPONENTS.has(imported)) {
            component = imported;
            break;
          }
          if (definition.node.type === 'ImportNamespaceSpecifier') {
            namespaceVariables.set(variable, module);
          }
        } else if (module === 'barrel') {
          const imported = importedName(definition.node);
          if (imported && COMPONENTS.has(imported)) {
            component = imported;
            break;
          }
          if (definition.node.type === 'ImportNamespaceSpecifier') {
            namespaceVariables.set(variable, module);
          }
        }
      } else if (definition.type === 'Variable' && definition.node.init) {
        component = resolveExpressionComponent(definition.node.init, definition.name);
        if (component) {
          break;
        }
      }
    }

    resolvingVariables.delete(variable);
    if (component) {
      componentVariables.set(variable, component);
    }
    return component;
  }

  function resolveExpressionComponent(node, anchor) {
    const expression = unwrapExpression(node);
    if (!expression) {
      return undefined;
    }

    if (expression.type === 'Identifier') {
      return resolveVariable(findVariable(sourceCode, anchor ?? expression, expression.name));
    }

    if (
      expression.type === 'MemberExpression' &&
      expression.object.type === 'Identifier' &&
      !expression.optional
    ) {
      const namespace = findVariable(sourceCode, anchor ?? expression, expression.object.name);
      resolveVariable(namespace);
      const module = namespaceVariables.get(namespace);
      const property = staticPropertyName(expression.property, expression.computed);
      return module && property && COMPONENTS.has(property) ? property : undefined;
    }

    return undefined;
  }

  function resolveJsxComponent(node) {
    if (node.type === 'JSXIdentifier') {
      return resolveVariable(findVariable(sourceCode, node, node.name));
    }

    if (
      node.type === 'JSXMemberExpression' &&
      node.object.type === 'JSXIdentifier' &&
      node.property.type === 'JSXIdentifier'
    ) {
      const namespace = findVariable(sourceCode, node, node.object.name);
      resolveVariable(namespace);
      const module = namespaceVariables.get(namespace);
      return module && COMPONENTS.has(node.property.name) ? node.property.name : undefined;
    }

    return undefined;
  }

  function inspectExpression(node, component, propertyNode, seenVariables) {
    const expression = unwrapExpression(node);
    if (!expression) {
      return;
    }

    if (
      expression.type === 'MemberExpression' &&
      expression.object.type === 'Identifier' &&
      !expression.optional
    ) {
      const variable = findVariable(sourceCode, expression, expression.object.name);
      const propertyName = staticPropertyName(expression.property, expression.computed);
      if (!variable || !propertyName || seenVariables.has(variable)) {
        return;
      }
      seenVariables.add(variable);
      try {
        for (const definition of variable.defs ?? []) {
          if (definition.type !== 'Variable' || !definition.node.init) {
            continue;
          }
          let initializer = unwrapExpression(definition.node.init);
          if (
            initializer?.type === 'CallExpression' &&
            initializer.callee.type === 'MemberExpression' &&
            initializer.callee.object.type === 'Identifier' &&
            initializer.callee.object.name === 'StyleSheet' &&
            staticPropertyName(initializer.callee.property, initializer.callee.computed) ===
              'create'
          ) {
            initializer = unwrapExpression(initializer.arguments[0]);
          }
          if (initializer?.type !== 'ObjectExpression') {
            continue;
          }
          const property = initializer.properties.find(
            (candidate) =>
              candidate.type === 'Property' &&
              staticPropertyName(candidate.key, candidate.computed) === propertyName,
          );
          if (property?.type === 'Property') {
            inspectExpression(property.value, component, propertyNode, seenVariables);
          }
        }
      } finally {
        seenVariables.delete(variable);
      }
      return;
    }

    if (expression.type === 'Identifier') {
      const variable = findVariable(sourceCode, expression, expression.name);
      if (!variable || seenVariables.has(variable)) {
        return;
      }
      seenVariables.add(variable);
      try {
        for (const definition of variable.defs ?? []) {
          if (definition.type === 'Variable' && definition.node.init) {
            inspectExpression(definition.node.init, component, propertyNode, seenVariables);
          }
        }
      } finally {
        seenVariables.delete(variable);
      }
      return;
    }

    if (expression.type === 'CallExpression') {
      // shortcut: keep style resolution bounded to same-file static values; extend only for a proven contract path.
      const callee = unwrapExpression(expression.callee);
      if (
        callee?.type === 'MemberExpression' &&
        callee.object.type === 'Identifier' &&
        callee.object.name === 'StyleSheet' &&
        staticPropertyName(callee.property, callee.computed) === 'create'
      ) {
        inspectExpression(expression.arguments[0], component, propertyNode, seenVariables);
      }
      return;
    }

    if (expression.type === 'ArrayExpression') {
      for (const element of expression.elements) {
        if (element) {
          inspectExpression(
            element.type === 'SpreadElement' ? element.argument : element,
            component,
            propertyNode,
            seenVariables,
          );
        }
      }
      return;
    }

    if (expression.type === 'ObjectExpression') {
      for (const property of expression.properties) {
        if (property.type === 'SpreadElement') {
          inspectExpression(property.argument, component, propertyNode, seenVariables);
          continue;
        }
        if (property.type !== 'Property') {
          continue;
        }
        const name = staticPropertyName(property.key, property.computed);
        if (name && VISUAL_STYLE_KEY.test(name)) {
          report(property, component, propertyNode, name, property.value);
        }
        if (
          property.value.type === 'ObjectExpression' ||
          property.value.type === 'ArrayExpression'
        ) {
          inspectExpression(property.value, component, propertyNode, seenVariables);
        }
      }
      return;
    }

    if (expression.type === 'ConditionalExpression' || expression.type === 'LogicalExpression') {
      inspectExpression(
        expression.consequent ?? expression.left,
        component,
        propertyNode,
        seenVariables,
      );
      inspectExpression(
        expression.alternate ?? expression.right,
        component,
        propertyNode,
        seenVariables,
      );
      return;
    }

    if (expression.type === 'ArrowFunctionExpression' || expression.type === 'FunctionExpression') {
      if (expression.body.type === 'BlockStatement') {
        for (const statement of expression.body.body) {
          if (statement.type === 'ReturnStatement' && statement.argument) {
            inspectExpression(statement.argument, component, propertyNode, seenVariables);
          }
        }
      } else {
        inspectExpression(expression.body, component, propertyNode, seenVariables);
      }
    }
  }

  function inspectPropExpression(node, component, propertyNode, seenVariables) {
    const expression = unwrapExpression(node);
    if (!expression) {
      return;
    }

    if (expression.type === 'Identifier') {
      const variable = findVariable(sourceCode, expression, expression.name);
      if (!variable || seenVariables.has(variable)) {
        return;
      }
      seenVariables.add(variable);
      try {
        for (const definition of variable.defs ?? []) {
          if (definition.type === 'Variable' && definition.node.init) {
            inspectPropExpression(definition.node.init, component, propertyNode, seenVariables);
          }
        }
      } finally {
        seenVariables.delete(variable);
      }
      return;
    }

    if (expression.type === 'ObjectExpression') {
      for (const property of expression.properties) {
        if (property.type === 'SpreadElement') {
          inspectPropExpression(property.argument, component, propertyNode, seenVariables);
          continue;
        }
        if (
          property.type !== 'Property' ||
          (property.computed && property.key.type !== 'Literal')
        ) {
          continue;
        }
        if (staticPropertyName(property.key, property.computed) === propertyNode) {
          inspectExpression(property.value, component, propertyNode, new Set());
        }
      }
      return;
    }

    if (expression.type === 'ConditionalExpression' || expression.type === 'LogicalExpression') {
      inspectPropExpression(
        expression.consequent ?? expression.left,
        component,
        propertyNode,
        seenVariables,
      );
      inspectPropExpression(
        expression.alternate ?? expression.right,
        component,
        propertyNode,
        seenVariables,
      );
    }
  }

  function report(node, component, propertyNode, property, valueNode) {
    const metadata = COMPONENTS.get(component);
    const key = legacyKey(
      file,
      component,
      propertyNode,
      property,
      normalizeTokens(sourceCode, valueNode),
    );
    const occurrence = (seenLegacyEntries.get(key) ?? 0) + 1;
    seenLegacyEntries.set(key, occurrence);
    const legacyEntry = legacyEntries[key];
    if (legacyEntry && occurrence <= legacyEntry.occurrences) {
      return;
    }
    context.report({
      node,
      message: `${component} ${propertyNode} '${property}' is a visual contract override. Use ${metadata.alternative}; move visual changes to a UI-only PR that updates the canonical component or recipe. Legacy key: ${key}`,
    });
  }

  return {
    JSXOpeningElement(node) {
      if (isUiOwnerFile(context.filename)) {
        return;
      }

      const component = resolveJsxComponent(node.name);
      if (!component) {
        return;
      }

      const metadata = COMPONENTS.get(component);
      for (const styleProp of metadata.styleProps) {
        const attribute = node.attributes.find(
          (candidate) => candidate.type === 'JSXAttribute' && candidate.name.name === styleProp,
        );
        if (attribute?.value?.type === 'JSXExpressionContainer') {
          inspectExpression(attribute.value.expression, component, styleProp, new Set());
        }
        for (const candidate of node.attributes) {
          if (candidate.type === 'JSXSpreadAttribute') {
            inspectPropExpression(candidate.argument, component, styleProp, new Set());
          }
        }
      }
    },
    'Program:exit'(node) {
      for (const [key, entry] of Object.entries(legacyEntries)) {
        if (!key.startsWith(`${file}::`)) {
          continue;
        }
        if ((seenLegacyEntries.get(key) ?? 0) < entry.occurrences) {
          context.report({
            node,
            message: `Legacy UI contract entry is stale because the override is no longer present: ${key}. Remove the entry.`,
          });
        }
      }
    },
  };
}

function loadPrimitivesBaseline(options) {
  if (options.baseline && typeof options.baseline === 'object') {
    return options.baseline.files ?? {};
  }

  const baselinePath = options.baselinePath
    ? path.resolve(REPOSITORY_ROOT, options.baselinePath)
    : DEFAULT_PRIMITIVES_BASELINE;
  return JSON.parse(readFileSync(baselinePath, 'utf8')).files ?? {};
}

function isStyleAttributeName(name) {
  return name === 'style' || name.endsWith('Style');
}

function isStyleSheetCreate(callee) {
  const expression = unwrapExpression(callee);
  if (
    expression?.type !== 'MemberExpression' ||
    staticPropertyName(expression.property, expression.computed) !== 'create'
  ) {
    return false;
  }
  const target = unwrapExpression(expression.object);
  if (target?.type === 'Identifier') {
    return target.name === 'StyleSheet';
  }
  return (
    target?.type === 'MemberExpression' &&
    staticPropertyName(target.property, target.computed) === 'StyleSheet'
  );
}

function createPrimitivesOnlyRule(context) {
  const sourceCode = context.sourceCode;
  if (isUiOwnerFile(context.filename)) {
    return {};
  }

  const options = context.options[0] ?? {};
  const baseline = loadPrimitivesBaseline(options)[relativeFileName(context.filename)] ?? {};
  const rawPrimitives = [];
  const rawIcons = [];
  const visualProperties = new Map();
  const visitedNodes = new Set();
  const visitedSheets = new Set();

  // StyleSheet.create 인자의 최상위 키는 스타일 이름이라 건너뛰고 값 객체 안의 키만 센다.
  function collectStyleSheet(argument) {
    const expression = unwrapExpression(argument);
    if (expression?.type === 'Identifier') {
      if (!visitedSheets.has(expression)) {
        visitedSheets.add(expression);
        for (const init of sameFileInitializers(expression)) {
          collectStyleSheet(init);
        }
      }
      return;
    }
    if (expression?.type !== 'ObjectExpression') {
      collectVisualProperties(expression);
      return;
    }
    for (const property of expression.properties) {
      if (property.type === 'SpreadElement') {
        collectStyleSheet(property.argument);
      } else {
        collectVisualProperties(property.value);
      }
    }
  }

  // 같은 파일의 const/let 변수 초기값. 구조 분해는 어느 부분인지 알 수 없어 따라가지 않는다.
  function sameFileInitializers(identifier) {
    const variable = findVariable(sourceCode, identifier, identifier.name);
    return (variable?.defs ?? [])
      .filter(
        (definition) =>
          definition.type === 'Variable' &&
          definition.node.id.type === 'Identifier' &&
          definition.node.init,
      )
      .map((definition) => definition.node.init);
  }

  // StyleSheet.create 호출은 CallExpression 방문자가 따로 세므로 변수를 따라 들어가지 않는다.
  function isFollowableInitializer(node) {
    const expression = unwrapExpression(node);
    return (
      expression?.type === 'ObjectExpression' ||
      expression?.type === 'ArrayExpression' ||
      expression?.type === 'ConditionalExpression' ||
      expression?.type === 'LogicalExpression' ||
      expression?.type === 'Identifier' ||
      expression?.type === 'MemberExpression'
    );
  }

  function functionResults(node) {
    if (node.body.type !== 'BlockStatement') {
      return [node.body];
    }
    return node.body.body
      .filter((statement) => statement.type === 'ReturnStatement' && statement.argument)
      .map((statement) => statement.argument);
  }

  // 같은 속성이 여러 경로로 도달해도 노드 단위로 한 번만 센다.
  function collectVisualProperties(root) {
    const pending = [root];
    while (pending.length > 0) {
      const node = pending.pop();
      if (!node || typeof node.type !== 'string' || visitedNodes.has(node)) {
        continue;
      }
      visitedNodes.add(node);

      if (node.type === 'ObjectExpression') {
        for (const property of node.properties) {
          if (property.type !== 'Property') {
            pending.push(property);
            continue;
          }
          const name = staticPropertyName(property.key, property.computed);
          if (name && VISUAL_STYLE_KEY.test(name)) {
            visualProperties.set(property, name);
          }
          if (property.computed) {
            pending.push(property.key);
          }
          pending.push(property.value);
        }
        continue;
      }

      if (node.type === 'Identifier') {
        for (const init of sameFileInitializers(node)) {
          const expression = unwrapExpression(init);
          if (
            expression?.type === 'ArrowFunctionExpression' ||
            expression?.type === 'FunctionExpression'
          ) {
            // 함수에 담긴 스타일은 반환값만 따라간다. 본문의 다른 객체는 스타일로 흘러간다는 증거가 없다.
            pending.push(...functionResults(expression));
          } else if (isFollowableInitializer(expression)) {
            pending.push(expression);
          }
        }
        continue;
      }

      if (
        node.type === 'MemberExpression' &&
        node.object.type === 'Identifier' &&
        !node.computed &&
        node.property.type === 'Identifier'
      ) {
        for (const init of sameFileInitializers(node.object)) {
          const object = unwrapExpression(init);
          if (object?.type !== 'ObjectExpression') {
            continue;
          }
          for (const property of object.properties) {
            if (
              property.type === 'Property' &&
              staticPropertyName(property.key, property.computed) === node.property.name
            ) {
              pending.push(property.value);
            }
          }
        }
        continue;
      }

      for (const key of sourceCode.visitorKeys[node.type] ?? []) {
        if (
          (node.type === 'MemberExpression' && key === 'property' && !node.computed) ||
          (node.type === 'Property' && key === 'key' && !node.computed)
        ) {
          continue;
        }
        const child = node[key];
        if (Array.isArray(child)) {
          pending.push(...child);
        } else if (child) {
          pending.push(child);
        }
      }
    }
  }

  function importBinding(anchor, name) {
    const variable = findVariable(sourceCode, anchor, name);
    const definition = variable?.defs?.find((candidate) => candidate.type === 'ImportBinding');
    const source = definition?.parent?.source?.value;
    return definition && typeof source === 'string' ? { definition, source } : undefined;
  }

  function namedPrimitive(anchor, localName) {
    const binding = importBinding(anchor, localName);
    if (binding?.definition.node.type !== 'ImportSpecifier') {
      return undefined;
    }
    const imported = importedName(binding.definition.node);
    return imported && RAW_PRIMITIVE_SOURCES.get(binding.source)?.has(imported)
      ? imported
      : undefined;
  }

  function namespacePrimitive(anchor, namespaceName, member) {
    const binding = importBinding(anchor, namespaceName);
    const type = binding?.definition.node.type;
    return (type === 'ImportNamespaceSpecifier' || type === 'ImportDefaultSpecifier') &&
      RAW_PRIMITIVE_SOURCES.get(binding.source)?.has(member)
      ? member
      : undefined;
  }

  // View와 Animated.View는 레이아웃 컨테이너라 세지 않으므로 Animated 쪽은 Text만 본다.
  function isReactNativeAnimated(anchor, localName) {
    const binding = importBinding(anchor, localName);
    return (
      binding?.source === 'react-native' &&
      binding.definition.node.type === 'ImportSpecifier' &&
      importedName(binding.definition.node) === 'Animated'
    );
  }

  function isReactNativeNamespace(anchor, localName) {
    const binding = importBinding(anchor, localName);
    const type = binding?.definition.node.type;
    return (
      binding?.source === 'react-native' &&
      (type === 'ImportNamespaceSpecifier' || type === 'ImportDefaultSpecifier')
    );
  }

  function primitiveOfExpression(node) {
    const expression = unwrapExpression(node);
    if (expression?.type === 'Identifier') {
      return namedPrimitive(expression, expression.name);
    }
    if (
      expression?.type === 'MemberExpression' &&
      expression.object.type === 'Identifier' &&
      !expression.optional
    ) {
      const member = staticPropertyName(expression.property, expression.computed);
      return member ? namespacePrimitive(expression, expression.object.name, member) : undefined;
    }
    return undefined;
  }

  function animatedCallee(callee) {
    const expression = unwrapExpression(callee);
    if (
      expression?.type !== 'MemberExpression' ||
      expression.optional ||
      staticPropertyName(expression.property, expression.computed) !== 'createAnimatedComponent'
    ) {
      return false;
    }
    const target = unwrapExpression(expression.object);
    if (target?.type === 'Identifier') {
      return isReactNativeAnimated(target, target.name);
    }
    return (
      target?.type === 'MemberExpression' &&
      target.object.type === 'Identifier' &&
      staticPropertyName(target.property, target.computed) === 'Animated' &&
      isReactNativeNamespace(target, target.object.name)
    );
  }

  // Animated.createAnimatedComponent(X)로 만든 컴포넌트는 JSX에서 쓴 곳마다 X 한 건으로 센다.
  function wrappedPrimitive(variable) {
    for (const definition of variable?.defs ?? []) {
      if (definition.type !== 'Variable' || definition.node.id.type !== 'Identifier') {
        continue;
      }
      const init = unwrapExpression(definition.node.init);
      if (init?.type === 'CallExpression' && animatedCallee(init.callee) && init.arguments[0]) {
        const name = primitiveOfExpression(init.arguments[0]);
        if (name) {
          return name;
        }
      }
    }
    return undefined;
  }

  function rawPrimitiveDetail(nameNode) {
    if (nameNode.type === 'JSXIdentifier') {
      const direct = namedPrimitive(nameNode, nameNode.name);
      if (direct) {
        return `<${direct}>`;
      }
      const wrapped = wrappedPrimitive(findVariable(sourceCode, nameNode, nameNode.name));
      return wrapped ? `<${wrapped}> (Animated.createAnimatedComponent)` : undefined;
    }
    if (nameNode.type !== 'JSXMemberExpression') {
      return undefined;
    }
    const member = nameNode.property.name;
    const object = nameNode.object;
    if (object.type === 'JSXIdentifier') {
      const direct = namespacePrimitive(nameNode, object.name, member);
      if (direct) {
        return `<${direct}>`;
      }
      return member === 'Text' && isReactNativeAnimated(nameNode, object.name)
        ? '<Animated.Text>'
        : undefined;
    }
    return member === 'Text' &&
      object.type === 'JSXMemberExpression' &&
      object.object.type === 'JSXIdentifier' &&
      object.property.name === 'Animated' &&
      isReactNativeNamespace(nameNode, object.object.name)
      ? '<Animated.Text>'
      : undefined;
  }

  // 가져온 lucide 이름이나 lucide 이름을 고르는 조건식 변수를 JSX로 그리는 곳을 찾는다.
  // 조건식은 두 가지 모두 센다. 정적으로 알 수 없는 props.icon 같은 값은 세지 않는다.
  function lucideIconOfName(anchor, name, seen) {
    const binding = importBinding(anchor, name);
    if (binding) {
      return binding.source === LUCIDE_SOURCE && binding.definition.node.type === 'ImportSpecifier'
        ? importedName(binding.definition.node)
        : undefined;
    }
    if (seen.has(name)) {
      return undefined;
    }
    seen.add(name);
    const variable = findVariable(sourceCode, anchor, name);
    for (const definition of variable?.defs ?? []) {
      if (definition.type !== 'Variable' || definition.node.id.type !== 'Identifier') {
        continue;
      }
      const found = lucideIconOfExpression(definition.node.init, anchor, seen);
      if (found) {
        return found;
      }
    }
    return undefined;
  }

  function lucideIconOfExpression(node, anchor, seen = new Set()) {
    const expression = unwrapExpression(node);
    if (expression?.type === 'Identifier') {
      return lucideIconOfName(anchor, expression.name, seen);
    }
    if (expression?.type === 'ConditionalExpression') {
      return (
        lucideIconOfExpression(expression.consequent, anchor, seen) ??
        lucideIconOfExpression(expression.alternate, anchor, seen)
      );
    }
    return undefined;
  }

  function rawIconDetail(nameNode) {
    if (nameNode.type === 'JSXIdentifier') {
      const icon = lucideIconOfName(nameNode, nameNode.name, new Set());
      return icon ? `<${icon}>` : undefined;
    }
    if (nameNode.type === 'JSXMemberExpression' && nameNode.object.type === 'JSXIdentifier') {
      const binding = importBinding(nameNode, nameNode.object.name);
      return binding?.definition.node.type === 'ImportNamespaceSpecifier' &&
        binding.source === LUCIDE_SOURCE
        ? `<${nameNode.object.name}.${nameNode.property.name}>`
        : undefined;
    }
    return undefined;
  }

  function reportCategory(category, nodes, details, programNode) {
    const current = nodes.length;
    const allowed = baseline[category] ?? 0;
    if (current > allowed) {
      for (const [index, node] of nodes.slice(allowed).entries()) {
        context.report({
          node,
          message: `${category} ${details[allowed + index]}: 현재 ${current}건, baseline ${allowed}건. ${
            category === 'raw-icon'
              ? '아이콘은 components/ui/Icon으로 그려라.'
              : '화면과 기능 컴포넌트는 components/ui의 기본 컴포넌트를 조합하라.'
          }`,
        });
      }
    } else if (current < allowed) {
      context.report({
        node: programNode,
        message: `${category}: 현재 ${current}건, baseline ${allowed}건. scripts/ui-primitives-baseline.json의 baseline을 ${current}(으)로 낮춰라.`,
      });
    }
  }

  return {
    JSXOpeningElement(node) {
      const detail = rawPrimitiveDetail(node.name);
      if (detail) {
        rawPrimitives.push({ node, detail });
      }
      const iconDetail = rawIconDetail(node.name);
      if (iconDetail) {
        rawIcons.push({ node, detail: iconDetail });
      }
    },
    CallExpression(node) {
      if (isStyleSheetCreate(node.callee) && node.arguments[0]) {
        collectStyleSheet(node.arguments[0]);
      }
    },
    JSXAttribute(node) {
      if (node.name.type === 'JSXIdentifier' && isStyleAttributeName(node.name.name)) {
        collectVisualProperties(node.value);
      }
    },
    'Program:exit'(programNode) {
      const visual = [...visualProperties].sort(([a], [b]) => a.range[0] - b.range[0]);
      reportCategory(
        'raw-primitive',
        rawPrimitives.map(({ node }) => node),
        rawPrimitives.map(({ detail }) => detail),
        programNode,
      );
      reportCategory(
        'visual-style',
        visual.map(([node]) => node),
        visual.map(([, name]) => name),
        programNode,
      );
      reportCategory(
        'raw-icon',
        rawIcons.map(({ node }) => node),
        rawIcons.map(({ detail }) => detail),
        programNode,
      );
    },
  };
}

const plugin = {
  rules: {
    'no-visual-style-overrides': {
      meta: {
        type: 'problem',
        docs: {
          description: 'prevent consumer visual style overrides of canonical UI components',
        },
        schema: [
          {
            type: 'object',
            additionalProperties: true,
          },
        ],
      },
      create: createRule,
    },
    'primitives-only': {
      meta: {
        type: 'problem',
        docs: {
          description:
            'count raw React Native primitives and visual styles outside components/ui against a decrease-only baseline',
        },
        schema: [
          {
            type: 'object',
            additionalProperties: false,
            properties: {
              baseline: { type: 'object' },
              baselinePath: { type: 'string' },
            },
          },
        ],
      },
      create: createPrimitivesOnlyRule,
    },
  },
};

export default plugin;
