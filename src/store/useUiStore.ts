import { create } from 'zustand';

interface UiState {
  tabBarHidden: boolean;
  setTabBarHidden: (hidden: boolean) => void;
  searchFocusTick: number;
  triggerSearchFocus: () => void;
}

export const useUiStore = create<UiState>((set) => ({
  tabBarHidden: false,
  setTabBarHidden: (hidden) =>
    set((s) => (s.tabBarHidden === hidden ? s : { tabBarHidden: hidden })),
  searchFocusTick: 0,
  triggerSearchFocus: () => set((s) => ({ searchFocusTick: s.searchFocusTick + 1 })),
}));
