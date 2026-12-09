import { createContext } from 'react';
import type { TextTone } from './Text';

// 사진 위 IconButton처럼 컨트롤이 아이콘 색을 정하는 곳에서 호출부가 tone을 반복하지 않게 한다.
export const IconToneContext = createContext<TextTone | undefined>(undefined);
