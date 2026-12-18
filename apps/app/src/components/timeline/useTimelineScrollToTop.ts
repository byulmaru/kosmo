import { useCallback } from 'react';
import { Platform } from 'react-native';
import { useShellChrome } from '../shell/ShellChromeContext';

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
