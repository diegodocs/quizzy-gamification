import type { Avatar } from './api';

export const BASES = ['🦊', '🐼', '🐸', '🦄', '🐙', '🐵', '🦁', '🐧', '🐯', '🐨', '🐲', '👽', '🤖', '🦖', '🐝', '🦉', '🐱', '🐶', '🌮', '🍕'];
export const ACCESSORIES = ['', '👑', '🎩', '🕶️', '🎧', '🥳', '🧢', '🎀', '⭐', '🔥', '🌈', '🍌'];
export const BGS = ['#ff6b6b', '#ffa94d', '#ffd43b', '#69db7c', '#38d9a9', '#4dabf7', '#748ffc', '#da77f2', '#f783ac', '#a9e34b'];

const ADJ = ['Sneaky', 'Turbo', 'Captain', 'Wobbly', 'Cosmic', 'Sleepy', 'Mighty', 'Spicy', 'Fluffy', 'Ninja', 'Giga', 'Funky', 'Grumpy', 'Lucky', 'Zesty', 'Brave', 'Jolly', 'Cheeky', 'Electric', 'Dizzy'];
const NOUN = ['Taco', 'Penguin', 'Waffle', 'Llama', 'Pickle', 'Noodle', 'Badger', 'Unicorn', 'Muffin', 'Walrus', 'Potato', 'Dragon', 'Banana', 'Otter', 'Falcon', 'Toaster', 'Yeti', 'Robot', 'Cactus', 'Goblin'];

const pick = <T,>(a: T[]): T => a[Math.floor(Math.random() * a.length)];

export const randomAlias = () => `${pick(ADJ)} ${pick(NOUN)}`;
export const randomAvatar = (): Avatar => ({ base: pick(BASES), bg: pick(BGS), accessory: pick(ACCESSORIES) });
