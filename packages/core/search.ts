export const SearchTab = {
  POPULAR: 'popular',
  LATEST: 'latest',
  MEDIA: 'media',
  PEOPLE: 'people',
} as const;
export type SearchTab = (typeof SearchTab)[keyof typeof SearchTab];

export const SEARCH_TABS = [
  SearchTab.POPULAR,
  SearchTab.LATEST,
  SearchTab.MEDIA,
  SearchTab.PEOPLE,
] as const satisfies readonly SearchTab[];

export const DEFAULT_SEARCH_TAB: SearchTab = SearchTab.PEOPLE;

export const parseSearchTab = (value: string | null): SearchTab =>
  SEARCH_TABS.includes(value as SearchTab) ? (value as SearchTab) : DEFAULT_SEARCH_TAB;
