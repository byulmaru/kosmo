import { useCallback } from 'react';
import { Platform } from 'react-native';
import { useShellChrome } from '../shell/ShellChromeContext';

// 새로고침 없이 스크롤만 올린다. 헤더 영역 탭은 재선택(스크롤 + 새로고침)과 다르다.
export function useTimelineScrollToTop() {
  const shellChrome = useShellChrome();
  const reselectTab = shellChrome?.reselectTab;

  return useCallback(() => {
    if (Platform.OS === 'web') {
      window.scrollTo({ behavior: 'auto', left: 0, top: 0 });
    } else {
      reselectTab?.('home');
    }
  }, [reselectTab]);
}
