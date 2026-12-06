'use strict';

/* eslint @typescript-eslint/no-require-imports: off -- The CommonJS loader is needed to scope Babel's Flow transform and intercept React Native internals in this test process. */

const Module = require('node:module');
const React = require('react');
const TestRenderer = require('react-test-renderer');
const babel = require('@babel/core');

const expoPreset = require.resolve('babel-preset-expo');

const originalLoad = Module._load;
const originalJsLoader = Module._extensions['.js'];
const hadDev = Object.prototype.hasOwnProperty.call(global, '__DEV__');
const previousDev = global.__DEV__;
const hadActEnvironment = Object.prototype.hasOwnProperty.call(global, 'IS_REACT_ACT_ENVIRONMENT');
const previousActEnvironment = global.IS_REACT_ACT_ENVIRONMENT;
let environmentInstalled = false;
let root = null;

// 호스트 인스턴스마다 안정적인 숫자 tag를 부여한다. 테스트가 tag를 들고 있다가
// 리렌더 뒤에 다시 넘기므로 tag 동일성이 리렌더를 가로질러 유지되어야 한다.
const HostParentContext = React.createContext(null);
const hosts = new Map();
const nodeHandles = new Map();
// react-test-renderer가 ref에 넘기는 객체(createNodeMock 결과)를 tag로 되돌린다.
// Pressable 쪽 findNodeHandle 비교가 이 매핑에 의존한다.
const instanceTags = new WeakMap();
let nextTag = 800;
let responderTagValue = null;
let activeTouch = null;
let clock = 0;

function nextTimestamp() {
  clock += 100;
  return clock;
}

function nodeFor(tag) {
  let node = nodeHandles.get(tag);
  if (!node) {
    node = {
      tag,
      measure(callback) {
        callback(0, 0, 100, 100, 0, 0);
      },
    };
    nodeHandles.set(tag, node);
  }
  return node;
}

function hostComponent(type) {
  const Host = React.forwardRef(function HostComponent(props, ref) {
    const parentTag = React.useContext(HostParentContext);
    const [tag] = React.useState(() => {
      nextTag += 1;
      return nextTag;
    });
    const { children, ...hostProps } = props;
    hosts.set(tag, { type, props: hostProps, parentTag });
    React.useLayoutEffect(
      () => () => {
        hosts.delete(tag);
        nodeHandles.delete(tag);
      },
      [tag],
    );
    const setRef = (instance) => {
      if (instance) {
        instanceTags.set(instance, tag);
      }
      if (typeof ref === 'function') {
        ref(instance);
      } else if (ref) {
        ref.current = instance;
      }
    };
    return React.createElement(
      HostParentContext.Provider,
      { value: tag },
      React.createElement(type, { ...props, ref: setRef }, children),
    );
  });
  Host.displayName = type;
  return Host;
}

const Platform = {
  OS: 'ios',
  Version: 18,
  isTV: false,
  select(options) {
    return options[this.OS] ?? options.default;
  },
};
const StyleSheet = {
  absoluteFill: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 },
  create(styles) {
    return styles;
  },
  flatten(style) {
    if (Array.isArray(style)) {
      return Object.assign({}, ...style.map((item) => StyleSheet.flatten(item) ?? {}));
    }
    return style;
  },
};

const View = hostComponent('RCTView');
const Text = hostComponent('RCTText');
const ScrollView = hostComponent('RCTScrollView');
ScrollView.Context = React.createContext(null);
const ActivityIndicator = hostComponent('RCTActivityIndicator');
const RCTModalHostView = hostComponent('RCTModalHostView');
const RootTagContext = React.createContext(null);
const AppContainer = ({ children }) => children;
const I18nManager = {
  isRTL: false,
  allowRTL() {},
  forceRTL() {},
  getConstants() {
    return { isRTL: false };
  },
};
const NativeEventEmitter = class {
  addListener() {
    return { remove() {} };
  }
};
const VirtualizedLists = { VirtualizedListContextResetter: React.Fragment };

function isPressability(filename) {
  return filename?.endsWith('/Libraries/Pressability/Pressability.js');
}
function isPressable(filename) {
  return filename?.endsWith('/Libraries/Components/Pressable/Pressable.js');
}
function isModal(filename) {
  return filename?.endsWith('/Libraries/Modal/Modal.js');
}
function loadNativeHarnessModule(request, parent, isMain) {
  const parentFilename = parent?.filename;

  // 브리지 네이티브 모듈은 이 프로세스에 없다. Pressability의 measure 호출은
  // createNodeMock이 받으므로 UIManager는 빈 객체로 대체해도 관찰 결과가 같다.
  if (/(^|\/)(BatchedBridge\/NativeModules|ReactNative\/UIManager)(\.js)?$/.test(request)) {
    return { __esModule: true, default: {} };
  }

  if (isPressability(parentFilename)) {
    if (request.includes('ReactNativeFeatureFlags')) {
      return {
        shouldPressibilityUseW3CPointerEventsForHover() {
          return false;
        },
      };
    }
    if (request === '../Components/Sound/SoundManager') {
      return { __esModule: true, default: { playTouchSound() {} } };
    }
    if (request === '../Utilities/Platform') {
      return { __esModule: true, default: Platform };
    }
    if (request === './HoverState') {
      return {
        isHoverEnabled() {
          return false;
        },
      };
    }
    if (request === './PressabilityPerformanceEventEmitter.js') {
      return { __esModule: true, default: { emitEvent() {} } };
    }
  }
  if (isPressable(parentFilename)) {
    if (request === '../View/View') {
      return { __esModule: true, default: View };
    }
    if (request === './useAndroidRippleForView') {
      return { __esModule: true, default: () => undefined };
    }
    if (request === '../../Pressability/PressabilityDebug') {
      return { PressabilityDebugView: () => null };
    }
  }
  if (isModal(parentFilename)) {
    if (request === '../Components/ScrollView/ScrollView') {
      return { __esModule: true, default: ScrollView };
    }
    if (request === '../Components/View/View') {
      return { __esModule: true, default: View };
    }
    if (request === '../ReactNative/AppContainer') {
      return { __esModule: true, default: AppContainer };
    }
    if (request === '../ReactNative/I18nManager') {
      return { __esModule: true, default: I18nManager };
    }
    if (request === '../ReactNative/RootTag') {
      return { RootTagContext };
    }
    if (request === '../StyleSheet/StyleSheet') {
      return { __esModule: true, default: StyleSheet };
    }
    if (request === '../Utilities/Platform') {
      return { __esModule: true, default: Platform };
    }
    if (request === '../EventEmitter/NativeEventEmitter') {
      return { __esModule: true, default: NativeEventEmitter };
    }
    if (request === './NativeModalManager') {
      return null;
    }
    if (request === './RCTModalHostViewNativeComponent') {
      return { __esModule: true, default: RCTModalHostView };
    }
    if (request === '@react-native/virtualized-lists') {
      return VirtualizedLists;
    }
  }

  return originalLoad.call(this, request, parent, isMain);
}
function loadFlowModule(module, filename) {
  if (filename.includes('/node_modules/react-native/')) {
    const transformed = babel.transformFileSync(filename, {
      presets: [expoPreset],
      configFile: false,
      babelrc: false,
    });
    return module._compile(transformed.code, filename);
  }
  return originalJsLoader(module, filename);
}
function installEnvironment() {
  if (environmentInstalled) {
    return;
  }
  global.__DEV__ = true;
  global.IS_REACT_ACT_ENVIRONMENT = true;
  Module._load = loadNativeHarnessModule;
  Module._extensions['.js'] = loadFlowModule;
  environmentInstalled = true;
}
function restoreEnvironment() {
  if (!environmentInstalled) {
    return;
  }
  Module._load = originalLoad;
  Module._extensions['.js'] = originalJsLoader;
  if (hadDev) {
    global.__DEV__ = previousDev;
  } else {
    delete global.__DEV__;
  }
  if (hadActEnvironment) {
    global.IS_REACT_ACT_ENVIRONMENT = previousActEnvironment;
  } else {
    delete global.IS_REACT_ACT_ENVIRONMENT;
  }
  environmentInstalled = false;
}

installEnvironment();
const { default: Pressable } = require('react-native/Libraries/Components/Pressable/Pressable');
const { default: Modal } = require('react-native/Libraries/Modal/Modal');
const { default: PanResponder } = require('react-native/Libraries/Interaction/PanResponder');

class AnimatedValue {
  constructor(value) {
    this.value = value;
  }
  setValue(value) {
    this.value = value;
  }
  interpolate() {
    return this;
  }
}
class AnimatedColor {
  constructor(value) {
    this.value = value;
  }
  setValue(value) {
    this.value = value;
  }
  stopAnimation(callback) {
    callback?.();
  }
}
const Animated = {
  View: hostComponent('RCTAnimatedView'),
  Color: AnimatedColor,
  Value: AnimatedValue,
  timing(value, config) {
    return {
      start(callback) {
        value.setValue(config.toValue);
        callback?.({ finished: true });
      },
      stop() {},
    };
  },
};
const nativeExports = {
  ActivityIndicator,
  Animated,
  Easing: { bezier: () => () => 1 },
  findNodeHandle: (ref) => (ref && instanceTags.get(ref)) ?? null,
  PanResponder: { create: () => ({ panHandlers: {} }) },
  Modal,
  processColor: (color) => color,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions() {
    return { width: 390, height: 844, scale: 1, fontScale: 1 };
  },
};

// 아래는 RN 네이티브 responder 시스템을 최소한으로 흉내 낸다. 터치 이벤트는
// 호스트 props의 responder 핸들러를 직접 호출하고, claim은 start/move 때
// capture → bubble 순서로 협상한다. Pressability와 PanResponder가 기대하는
// 이벤트 모양(currentTarget.measure, touchHistory)만 맞춘다.
function pathTo(tag) {
  const path = [];
  for (let current = tag; current != null; current = hosts.get(current)?.parentTag ?? null) {
    path.unshift(current);
  }
  return path;
}

function snapshotHistory() {
  return JSON.parse(JSON.stringify(activeTouch.history));
}

function eventFor(targetTag) {
  const touch = activeTouch;
  const nativeEvent = {
    identifier: touch.identifier,
    pageX: touch.pageX,
    pageY: touch.pageY,
    locationX: touch.pageX,
    locationY: touch.pageY,
    timestamp: touch.timestamp,
    target: targetTag,
    touches: touch.active ? [touch.toNative()] : [],
    changedTouches: [touch.toNative()],
  };
  return {
    nativeEvent,
    target: nodeFor(targetTag),
    touchHistory: snapshotHistory(),
    timeStamp: touch.timestamp,
    preventDefault() {},
    stopPropagation() {},
    persist() {},
  };
}

function callHandler(tag, name, base) {
  const handler = hosts.get(tag)?.props?.[name];
  if (typeof handler !== 'function') {
    return undefined;
  }
  return handler({ ...base, currentTarget: nodeFor(tag) });
}

function negotiate(targetTag, name, base) {
  const path = pathTo(targetTag);
  for (const tag of path) {
    if (callHandler(tag, `${name}Capture`, base) === true) {
      return tag;
    }
  }
  for (const tag of [...path].reverse()) {
    if (callHandler(tag, name, base) === true) {
      return tag;
    }
  }
  return null;
}

function grant(tag, base) {
  responderTagValue = tag;
  callHandler(tag, 'onResponderGrant', base);
}

function transfer(tag, base) {
  callHandler(responderTagValue, 'onResponderTerminate', base);
  grant(tag, base);
  callHandler(tag, 'onResponderMove', base);
}

function render(element) {
  installEnvironment();
  TestRenderer.act(() => {
    root = TestRenderer.create(element, {
      createNodeMock: () => ({
        measure(callback) {
          callback?.(0, 0, 100, 100, 0, 0);
        },
      }),
    });
  });
}

function unmount() {
  if (root) {
    TestRenderer.act(() => {
      root.unmount();
    });
    root = null;
  }
  hosts.clear();
  nodeHandles.clear();
  responderTagValue = null;
  activeTouch = null;
}

function firstTag(predicate) {
  for (const [tag, host] of hosts) {
    if (predicate(host)) {
      return tag;
    }
  }
  return undefined;
}
function tagByTestID(id) {
  return firstTag(({ props }) => props.testID === id);
}
function tagByAccessibilityLabel(label) {
  return firstTag(
    ({ props }) => props.accessibilityLabel === label || props['aria-label'] === label,
  );
}
function tagByViewName(name) {
  return firstTag(({ type }) => type === name);
}
function viewProps(tag) {
  return hosts.get(tag)?.props;
}
function modalDidDismiss() {
  const tag = tagByViewName('RCTModalHostView');
  if (tag === undefined) {
    throw new Error('The native Modal host is not mounted');
  }
  callHandler(tag, 'onDismiss', { nativeEvent: {} });
}
function layout(tag) {
  callHandler(tag, 'onLayout', {
    nativeEvent: { layout: { x: 0, y: 0, width: 100, height: 100 } },
  });
}

function touchStart(tag, point = { x: 20, y: 20 }) {
  installEnvironment();
  if (!hosts.has(tag)) {
    throw new Error(`No rendered native view exists for tag ${String(tag)}`);
  }
  const timestamp = nextTimestamp();
  activeTouch = {
    targetTag: tag,
    active: true,
    identifier: timestamp,
    pageX: point.x,
    pageY: point.y,
    timestamp,
    toNative() {
      return {
        identifier: this.identifier,
        pageX: this.pageX,
        pageY: this.pageY,
        locationX: this.pageX,
        locationY: this.pageY,
        timestamp: this.timestamp,
        target: this.targetTag,
      };
    },
    history: {
      touchBank: [
        {
          touchActive: true,
          startPageX: point.x,
          startPageY: point.y,
          startTimeStamp: timestamp,
          currentPageX: point.x,
          currentPageY: point.y,
          currentTimeStamp: timestamp,
          previousPageX: point.x,
          previousPageY: point.y,
          previousTimeStamp: timestamp,
        },
      ],
      indexOfSingleActiveTouch: 0,
      numberActiveTouches: 1,
      mostRecentTimeStamp: timestamp,
    },
  };
  TestRenderer.act(() => {
    const base = eventFor(tag);
    const claimant = negotiate(tag, 'onStartShouldSetResponder', base);
    if (claimant !== null) {
      grant(claimant, base);
    }
  });
}
function touchMove(point) {
  if (!activeTouch) {
    throw new Error('touchMove() requires an active touch');
  }
  const timestamp = nextTimestamp();
  const touch = activeTouch;
  const current = touch.history.touchBank[0];
  current.previousPageX = current.currentPageX;
  current.previousPageY = current.currentPageY;
  current.previousTimeStamp = current.currentTimeStamp;
  current.currentPageX = point.x;
  current.currentPageY = point.y;
  current.currentTimeStamp = timestamp;
  touch.history.mostRecentTimeStamp = timestamp;
  touch.pageX = point.x;
  touch.pageY = point.y;
  touch.timestamp = timestamp;
  TestRenderer.act(() => {
    const base = eventFor(touch.targetTag);
    if (responderTagValue === null) {
      const claimant = negotiate(touch.targetTag, 'onMoveShouldSetResponder', base);
      if (claimant !== null) {
        grant(claimant, base);
        callHandler(claimant, 'onResponderMove', base);
      }
      return;
    }
    const claimant = negotiate(touch.targetTag, 'onMoveShouldSetResponder', base);
    const current = responderTagValue;
    if (
      claimant !== null &&
      claimant !== current &&
      callHandler(current, 'onResponderTerminationRequest', base) !== false
    ) {
      transfer(claimant, base);
      return;
    }
    callHandler(current, 'onResponderMove', base);
  });
}
function endTouch(type) {
  const touch = activeTouch;
  touch.active = false;
  const current = touch.history.touchBank[0];
  current.touchActive = false;
  current.currentTimeStamp = nextTimestamp();
  touch.history.numberActiveTouches = 0;
  touch.history.mostRecentTimeStamp = current.currentTimeStamp;
  touch.timestamp = current.currentTimeStamp;
  TestRenderer.act(() => {
    const base = eventFor(touch.targetTag);
    const current = responderTagValue;
    if (current !== null) {
      callHandler(current, type, base);
      responderTagValue = null;
    }
  });
  activeTouch = null;
}
function touchEnd() {
  if (!activeTouch) {
    throw new Error('touchEnd() requires an active touch; call touchStart(tag) first');
  }
  endTouch('onResponderRelease');
}
function touchCancel() {
  if (!activeTouch) {
    throw new Error('touchCancel() requires an active touch; call touchStart(tag) first');
  }
  endTouch('onResponderTerminate');
}
function responderTag() {
  return responderTagValue !== null && hosts.has(responderTagValue) ? responderTagValue : null;
}
function cleanup() {
  unmount();
  restoreEnvironment();
}

module.exports = {
  cleanup,
  modalDidDismiss,
  layout,
  nativeExports,
  PanResponder,
  render,
  responderTag,
  tagByAccessibilityLabel,
  tagByTestID,
  tagByViewName,
  touchCancel,
  touchEnd,
  touchMove,
  touchStart,
  unmount,
  viewProps,
};
