import type { PrizeWord } from './rules';

/** What every game gets: the prize the database drew, the prize table's words (most to least likely) for the
 *  layouts, whether the visitor asked for less motion, and the call that ends the animation. */
export interface GameProps { prize: PrizeWord; prizes: PrizeWord[]; reduced: boolean; onReveal: () => void }
