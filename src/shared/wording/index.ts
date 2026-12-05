import { ar } from './ar';
import { bho } from './bho';
import { bn } from './bn';
import { de } from './de';
import { es } from './es';
import { fr } from './fr';
import { hi } from './hi';
import { id } from './id';
import { ja } from './ja';
import { kn } from './kn';
import { ko } from './ko';
import { mai } from './mai';
import { nl } from './nl';
import { pl } from './pl';
import { pt } from './pt';
import { ru } from './ru';
import { ta } from './ta';
import { te } from './te';
import type { LanguageWording } from './types';
import { ur } from './ur';
import { vi } from './vi';
import { zh } from './zh';

/** The desktop wording of every language of the site other than English, which is in ../desktop-wording.ts. */
export const LANGUAGE_WORDING: readonly LanguageWording[] = [ar, bho, bn, de, es, fr, hi, id, ja, kn, ko, mai, nl, pl, pt, ru, ta, te, ur, vi, zh];
