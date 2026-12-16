/** Local date as YYYY-MM-DD (device time zone). */
export type DayKey = string;

export type ActivityLevel = 'low' | 'light' | 'moderate' | 'high';
export type Pace = 'gentle' | 'steady';
export type MealType = 'breakfast' | 'snack1' | 'lunch' | 'snack2' | 'dinner' | 'night';

export interface Nutrients {
  kcal: number;
  protein: number;
  carbs: number;
  fat: number;
  fiber: number;
  sugar: number;
  /** mg; undefined when the source has no value. */
  sodium?: number;
}

export interface Targets {
  kcal: number;
  protein: number;
  carbs: number;
  fat: number;
  fiber: number;
  waterMl: number;
  /** Fruit + vegetable servings per day. */
  produce: number;
}

export interface Profile {
  id: 'me';
  name: string;
  sex: 'female';
  age: number;
  heightCm: number;
  startWeight: number;
  startDate: DayKey;
  goalWeight: number;
  finalWeight: number;
  activity: ActivityLevel;
  strengthPerWeek: number;
  pace: Pace;
  mealsPerDay: number;
  mealTimes: string[];
  trackMeasurements: boolean;
  trackPhotos: boolean;
  waterGoalMl: number;
  likes: string;
  dislikes: string;
  /** Calculated from the questionnaire. */
  calculated: Targets;
  /** Manual override, if she chose one. Low values need professional approval. */
  manual?: Partial<Targets> & { approvedByPro?: boolean };
  createdAt: number;
}

export type UnitKey = 'g' | 'ml' | 'unit' | 'slice' | 'cup' | 'tbsp' | 'tsp' | 'serving';

export interface FoodUnit {
  key: UnitKey;
  /** Grams (or ml) in one of this unit. */
  grams: number;
  label?: string;
}

export type FoodCategory =
  | 'protein' | 'dairy' | 'grain' | 'vegetable' | 'fruit' | 'fat' | 'legume' | 'sweet' | 'drink' | 'dish' | 'other';

export interface Food {
  id: string;
  name: string;
  aliases: string[];
  category: FoodCategory;
  /** Values per 100 g (or 100 ml). */
  per100: Nutrients;
  units: FoodUnit[];
  defaultUnit: UnitKey;
  /** Counts as a fruit/vegetable serving per 80 g. */
  produce?: boolean;
  sweet?: boolean;
  /** Approximate value (general nutrition tables), not a label. */
  estimate: boolean;
  custom?: boolean;
  /** A built-in item she corrected; kept as-is on app updates. */
  edited?: boolean;
  favorite?: boolean;
  barcode?: string;
}

export interface MealItem {
  id: string;
  foodId?: string;
  name: string;
  qty: number;
  unit: UnitKey;
  grams: number;
  n: Nutrients;
  produceServings: number;
  estimate: boolean;
  sweet?: boolean;
}

export interface Meal {
  id: string;
  date: DayKey;
  time: string; // HH:MM
  type: MealType;
  items: MealItem[];
  photoId?: string;
  note?: string;
  /** Free text she typed, kept for reference. */
  text?: string;
  /** The fixed meal this entry was copied from (for "last eaten"); the items are an independent copy. */
  templateId?: string;
  createdAt: number;
}

export type TemplateKind = 'breakfast' | 'lunch' | 'dinner' | 'snack';

/**
 * A fixed meal ("הארוחות שלי"): a TEMPLATE. Logging it copies its items into a new Meal,
 * so later edits to the template never change past diary entries.
 */
export interface SavedMeal {
  id: string;
  name: string;
  kind: TemplateKind;
  items: MealItem[];
  /** >1 means a recipe divided into portions; items are for the whole pot. */
  servings: number;
  favorite: boolean;
  photoId?: string;
  /** Set when this is a variant of another meal (e.g. oats with banana / with strawberries). */
  variantOf?: string;
  createdAt: number;
  updatedAt?: number;
}

export interface WaterLog {
  id: string;
  date: DayKey;
  time: string;
  ml: number;
}

export interface Checkin {
  id: string;
  date: DayKey;
  weight?: number;
  waist?: number;
  hips?: number;
  belly?: number;
  photoId?: string;
  mood?: 1 | 2 | 3 | 4 | 5;
  energy?: 1 | 2 | 3 | 4 | 5;
  sleep?: 1 | 2 | 3 | 4 | 5;
  sleepHours?: number;
  period?: boolean;
  dizzy?: boolean;
  note?: string;
  createdAt: number;
}

export type WorkoutType = 'strength' | 'walk' | 'bike' | 'other';

export interface Workout {
  id: string;
  date: DayKey;
  type: WorkoutType;
  minutes: number;
  difficulty: 1 | 2 | 3 | 4 | 5;
  note?: string;
  createdAt: number;
}

export type Feeling = 'tired' | 'stressed' | 'bored' | 'sad' | 'happy' | 'none';
export type CravingOutcome = 'pending' | 'passed' | 'ate-planned' | 'ate' | 'meal';

export interface Craving {
  id: string;
  date: DayKey;
  time: string;
  hour: number;
  intensity: number;
  hungry: 'yes' | 'little' | 'no';
  hoursSinceMeal: number;
  feelings: Feeling[];
  suggestion: string;
  outcome: CravingOutcome;
  createdAt: number;
}

export interface Photo {
  id: string;
  blob: Blob;
  kind: 'meal' | 'progress';
  date: DayKey;
}

export type ReminderKind = 'morningWater' | 'waterGap' | 'lunchLog' | 'goal' | 'workout' | 'protein' | 'daySummary';

export interface ReminderSetting {
  on: boolean;
  time: string; // HH:MM; for waterGap the start of the active window
}

export interface Settings {
  id: 'app';
  theme: 'auto' | 'light' | 'dark';
  motivation: boolean;
  notifications: boolean; // system notifications allowed by her (on top of in-app)
  quiet: boolean;
  quietFrom: string;
  quietTo: string;
  reminders: Record<ReminderKind, ReminderSetting>;
  /** Last time each reminder fired (DayKey or timestamp) to keep them rare. */
  lastFired: Partial<Record<ReminderKind, number>>;
  pinHash?: string;
  pinSalt?: string;
  biometricId?: string;
  /** Weekly mission chosen per week (week start DayKey → mission code). */
  missions: Record<DayKey, { code: string; done?: boolean }>;
  safetyDismissedAt?: number;
  onboarded: boolean;
  /** Lock-screen notifications through the push server (opt-in). */
  push?: PushSettings;
}

export interface PushSettings {
  enabled: boolean;
  /** Random secret id of this device at the push server. */
  id: string;
  server: string;
  quote: ReminderSetting;
  /** Reminder to log each meal, some minutes after her usual meal times. */
  meals: { on: boolean; after: number };
  lastSyncAt?: number;
  error?: string;
}
