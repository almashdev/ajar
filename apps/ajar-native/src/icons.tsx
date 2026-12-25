import Svg, { Path } from 'react-native-svg';

// The app's icons: 24 by 24 line drawings, one stroke width, the text colour of where they stand. Never read aloud: the
// words beside them are.
const P: Record<string, string> = {
  home: 'M4 11 12 4l8 7M6 9.5V20h12V9.5M10 20v-6h4v6',
  search: 'M10.5 17a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13ZM15.5 15.5 20 20',
  bag: 'M5 8h14l-1 12H6L5 8ZM9 8V7a3 3 0 0 1 6 0v1',
  bell: 'M6 16V11a6 6 0 1 1 12 0v5l1.5 2h-15L6 16ZM10 20.5h4',
  menu: 'M4 7h16M4 12h16M4 17h16',
  list: 'M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01',
  chat: 'M4 5h16v11H10l-4 3.5V16H4V5Z',
  sun: 'M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6 7 7M17 17l1.4 1.4M18.4 5.6 17 7M7 17l-1.4 1.4',
  settings: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 9a2 2 0 1 0 0-4 2 2 0 0 0 0 4ZM9 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z',
  heart: 'M12 20 4.8 12.8a4.6 4.6 0 0 1 6.5-6.5l.7.7.7-.7a4.6 4.6 0 0 1 6.5 6.5L12 20Z',
  health: 'M3 12h4l2-5 4 10 2-5h6',
  shield: 'M12 3 5 6v5c0 4.5 2.8 8 7 10 4.2-2 7-5.5 7-10V6l-7-3Z',
  doc: 'M6 3h8l4 4v14H6V3ZM14 3v4h4M9 12h6M9 16h6',
  next: 'M9.5 6l6 6-6 6',
  back: 'M14.5 6l-6 6 6 6',
  down: 'M6 9.5l6 6 6-6',
  check: 'M5 12.5l4.5 4.5L19 7.5',
  close: 'M6 6l12 12M18 6 6 18',
  calendar: 'M5 6h14v14H5V6ZM5 10h14M9 3.5V7M15 3.5V7',
  plus: 'M12 5v14M5 12h14',
  flag: 'M6 21V4h11l-2 4 2 4H6',
  compare: 'M8 4v16M16 4v16M4 8l4-4 4 4M12 16l4 4 4-4',
  share: 'M12 15V4M8 7.5 12 3.5l4 4M6 12v8h12v-8',
  // the categories of the marketplace, by their id
  tools: 'M14.5 6.5a4 4 0 0 1 5-1l-2.6 2.6 1 1.9 2-.2.1-.1a4 4 0 0 1-5.5 3.8L8 20l-4-4 6.5-6.5a4 4 0 0 1 4-3Z',
  'cameras-electronics': 'M4 8h4l1.5-2.5h5L16 8h4v11H4V8ZM12 16.5a3.2 3.2 0 1 0 0-6.4 3.2 3.2 0 0 0 0 6.4Z',
  'party-events': 'M4 20 9 8l7 7L4 20ZM14 9c0-2 1-3 3-3M16 12c1.500-1 3-1 4 0M12 6c-.5-1.500 0-2.500 1-3M19 4h.01',
  'outdoor-camping': 'M3 19 12 5l9 14H3ZM12 5v14M9 19l3-5 3 5',
  sports: 'M12 20a8 8 0 1 0 0-16 8 8 0 0 0 0 16ZM5 8.500c4 1 10 1 14 0M5 15.500c4-1 10-1 14 0M12 4v16',
  'music-gear': 'M9 18V6l10-2v12M9 18a2.500 2.500 0 1 1-5 0 2.500 2.500 0 0 1 5 0ZM19 16a2.500 2.500 0 1 1-5 0 2.500 2.500 0 0 1 5 0Z',
  'home-garden': 'M12 21v-9M12 12c0-4 3-6 7-6 0 4-3 6-7 6ZM12 15c0-3-2.500-5-6-5 0 3 2.500 5 6 5Z',
  'baby-kids': 'M4 6h2l2 8h9a5 5 0 0 0-5-8v5H7M9.500 20a1.500 1.500 0 1 0 0-3 1.500 1.500 0 0 0 0 3ZM16 20a1.500 1.500 0 1 0 0-3 1.500 1.500 0 0 0 0 3Z',
  'equipment-hire': 'M3 17h11v-4H8V8H5v5H3v4ZM8 8l6-3 6 6v3h-3l-1-3-2-1M6 20h6',
  'books-media': 'M12 7c-2-1.500-5-2-8-1.500V18c3-.5 6 0 8 1.500 2-1.500 5-2 8-1.500V5.500C17 5 14 5.500 12 7ZM12 7v12.500',
  'vehicles-trailers': 'M3 16V8h10v8M13 11h4l3 3v2h-2M3 16h2M9 16h5M7 18a2 2 0 1 0 0-4 2 2 0 0 0 0 4ZM16 18a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z',
  'games-toys': 'M8 8h8a5 5 0 0 1 4.500 7c-.8 2-3 2-4 .5L15.500 14h-7L7.500 15.500c-1 1.500-3.200 1.500-4-.5A5 5 0 0 1 8 8ZM8 10v3M6.500 11.500h3M15.500 11h.01M17.500 12h.01',
  stays: 'M3 11 12 4l9 7M5 10v10h14V10M10 20v-6h4v6',
  chauffeur: 'M3 17v-4l2-5h14l2 5v4H3ZM5 13h14M7 19a1.500 1.500 0 1 0 0-3 1.500 1.500 0 0 0 0 3ZM17 19a1.500 1.500 0 1 0 0-3 1.500 1.500 0 0 0 0 3Z',
  'boats-watercraft': 'M4 14h16l-3 4H7l-3-4ZM11 11V4l6 7h-6ZM3 21c1.500 0 1.500-1 3-1s1.500 1 3 1 1.500-1 3-1 1.500 1 3 1 1.500-1 3-1 1.500 1 3 1',
  'kitchen-appliances': 'M5 10h14v6a4 4 0 0 1-4 4H9a4 4 0 0 1-4-4v-6ZM3 10h18M9 7c0-1.500 1-1.500 1-3M14 7c0-1.500 1-1.500 1-3',
  'furniture-decor': 'M6 11V7a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v4M4 11h3v3h10v-3h3v7H4v-7ZM6 18v2M18 18v2',
  'adventure-sports': 'M3 19 9 8l4 6 2-3 6 8H3ZM9 8V4l4 1.500L9 7',
  'fashion-costumes': 'M9 4 4 7l2 4 2-1v10h8V10l2 1 2-4-5-3c-.5 1.500-1.500 2-3 2S9.500 5.500 9 4Z',
  'fitness-wellness': 'M8 12h8M5 8v8M8 6v12M16 6v12M19 8v8M3 11v2M21 11v2'
};
export type IconName = string;
export const hasIcon = (n: string) => Object.hasOwn(P, n);
export function Icon({ name, color, size = 24, width = 1.8 }: { name: IconName; color: string; size?: number; width?: number }) {
  return <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" accessible={false}><Path d={P[name] ?? P.bag} stroke={color} strokeWidth={width} strokeLinecap="round" strokeLinejoin="round" /></Svg>;
}
