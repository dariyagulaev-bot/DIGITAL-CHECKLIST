/**
 * The Nadnadav data model. Shared by the app (offline copy in IndexedDB) and the server
 * (authoritative copy in the household's Durable Object). Every record lives in a "kind"
 * collection and is synced as a whole JSON object with field-level patches.
 */

export type MemberId = string; // 'daria', 'nadav', or a generated id for future members
export type Gender = 'f' | 'm';
export type Day = string; // YYYY-MM-DD (household local date)

// ---------- Members & household ----------

export type NagLevel = 1 | 2 | 3 | 4 | 5;
export type MemberMode = 'normal' | 'vacation' | 'sick' | 'busy';

export interface NotifyPrefs {
  tasks: boolean;
  shopping: boolean;
  payments: boolean;
  summaries: boolean;
  nudges: boolean;
  events: boolean;
}

export interface Member {
  id: MemberId;
  name: string;
  gender: Gender;
  color: string; // css color
  avatar?: string; // small data URL
  username?: string;
  nagLevel: NagLevel;
  quietFrom: string; // HH:MM
  quietTo: string; // HH:MM
  maxPerDay: number; // max automatic notifications per day
  remindAt: string; // HH:MM: daily reminder time for tasks due today without a time
  nagAt: string; // HH:MM: when overdue nags are sent
  notify: NotifyPrefs;
  mode: MemberMode;
  modeUntil?: Day;
  muteUntil?: number; // temporary silence for every push (ms)
  tz?: string;
  createdAt: number;
}

export interface Household {
  id: 'main';
  name: string;
  tz: string;
  weekStart: 0 | 1 | 6; // 0 = Sunday (Israel)
  gamification: boolean;
  shopRemindHours: number; // remind about an out-of-stock item not bought after N hours
  nudgeLimitPerHour: number;
  monthlyBudget?: number; // shekels
  aiPhrases?: boolean;
  weeklyGoal?: number; // shared points goal for the week
  createdAt: number;
}

// ---------- Inventory ----------

export type StockStatus = 'ok' | 'low' | 'out' | 'bought';

export interface Product {
  id: string;
  name: string;
  emoji?: string;
  photo?: string;
  category: string; // InventoryCategory id
  qty: number;
  desiredQty: number;
  unit?: string;
  brand?: string;
  price?: number;
  store?: string;
  barcode?: string;
  lastBought?: number;
  expiry?: Day;
  notes?: string;
  status: StockStatus;
  always?: boolean; // must always be at home
  favorite?: boolean;
  outHistory?: number[]; // timestamps the product ran out (last 12)
  demo?: boolean;
  createdAt: number;
  updatedBy?: MemberId;
}

// ---------- Shopping ----------

export interface ShopItem {
  id: string;
  name: string;
  key: string; // normalized name, used to prevent duplicates
  emoji?: string;
  productId?: string;
  aisle: string; // Aisle id
  qty: number;
  unit?: string;
  brand?: string;
  note?: string;
  photo?: string;
  urgent?: boolean;
  assignee?: MemberId;
  requestedBy: MemberId;
  addedAt: number;
  price?: number; // estimated unit price
  bought?: boolean;
  boughtBy?: MemberId;
  boughtAt?: number;
  tripId?: string;
  remindedAt?: number;
  demo?: boolean;
}

export interface ShopTrip {
  id: string;
  by: MemberId;
  startedAt: number;
  endedAt?: number;
  total?: number;
  receipt?: string;
  store?: string;
  items?: { name: string; qty: number }[];
}

export interface ShopList {
  id: string;
  name: string;
  items: { name: string; qty: number; productId?: string; aisle?: string; emoji?: string }[];
  createdAt: number;
}

// ---------- Tasks ----------

export type RecurType = 'once' | 'daily' | 'everyNDays' | 'weekly' | 'biweekly' | 'monthly' | 'quarterly' | 'yearly' | 'custom';

export interface Recurrence {
  type: RecurType;
  n?: number; // everyNDays: days; custom: count of `unit`
  unit?: 'day' | 'week' | 'month';
  weekdays?: number[]; // weekly/biweekly: 0=Sunday..6
  dom?: number; // monthly-type schedules: preferred day of month (keeps "the 31st" after a short month)
  anchor: 'completion' | 'calendar';
}

export type Assignee = MemberId | 'both' | 'rotate';

export interface Rotation {
  members: MemberId[];
  period: 'day' | 'week' | 'occurrence';
  index: number; // for 'occurrence': whose turn now
  anchorDay?: Day; // for day/week: the day members[0] starts
}

export type TaskStatus = 'open' | 'in_progress' | 'postponed' | 'pending_approval' | 'transfer_requested';

export interface Task {
  id: string;
  title: string;
  emoji?: string;
  category: string; // TaskCategory id
  assignee: Assignee;
  rotation?: Rotation;
  recurrence: Recurrence;
  due?: Day; // next due date (undefined = no date)
  dueTime?: string; // HH:MM
  durationMin: number;
  effort: 1 | 2 | 3 | 4 | 5;
  importance: 1 | 2 | 3;
  weight?: number; // manual override of the fairness weight
  mental?: boolean; // non-physical work (planning, admin)
  instructions?: string;
  notes?: string;
  reminders: boolean;
  requiresApproval?: boolean;
  photoOnDone?: boolean;
  status: TaskStatus;
  statusBy?: MemberId;
  transferTo?: MemberId;
  inProgressBy?: MemberId;
  snoozedUntil?: number; // notifications paused until (ms)
  mutedUntil?: Day; // muted for a while
  lastDoneAt?: number;
  lastDoneBy?: MemberId;
  lastDoneDay?: Day;
  applianceId?: string;
  archived?: boolean;
  favorite?: boolean;
  demo?: boolean;
  createdAt: number;
  createdBy?: MemberId;
}

/** One completed occurrence. The basis of every statistic. Id = `${taskId}:${occurrence}`. */
export interface Completion {
  id: string;
  taskId: string;
  title: string;
  emoji?: string;
  category: string;
  by: MemberId; // who did it (gets the credit)
  responsible?: MemberId; // who it was assigned to (undefined = shared)
  at: number;
  day: Day; // local day it was done
  due?: Day; // the occurrence that was done
  late: boolean;
  lateDays: number;
  minutes: number;
  effort: number;
  weight: number;
  mental?: boolean;
  photo?: string;
  approved?: boolean;
  points: number;
  demo?: boolean;
}

// ---------- Social ----------

export type NudgeKind = 'gentle' | 'funny' | 'urgent' | 'waiting' | 'today' | 'when' | 'still_open' | 'custom';

/**
 * A nudge ("נדנוד"): a real push to a partner. Sent now, at a scheduled time, or repeated until the
 * linked task is done / the product is bought. The server sends it and keeps its delivery state.
 *   pending   → created, the server sends it on the next step (or defers it to the end of quiet hours)
 *   scheduled → waits for sendAt
 *   active    → a repeating nudge between sends
 *   sent      → one-time nudge delivered
 *   stopped   → repeat ended by itself (task done, product bought, max reached)
 *   canceled  → canceled by the sender
 */
export type NudgeStatus = 'pending' | 'scheduled' | 'active' | 'sent' | 'stopped' | 'canceled';

export interface Nudge {
  id: string;
  from: MemberId;
  to: MemberId;
  kind: NudgeKind;
  title?: string;
  text: string;
  taskId?: string;
  productId?: string;
  at: number; // created
  status?: NudgeStatus; // missing = legacy nudge (already sent)
  sendAt?: number; // scheduled first send
  repeat?: { everyMin: number; max: number }; // repeat while the task is open / product missing
  nextAt?: number; // next send (deferrals and repeats)
  sentCount?: number;
  firstSentAt?: number;
  lastSentAt?: number;
  pushed?: boolean; // reached at least one phone
  stopReason?: 'done' | 'bought' | 'max' | 'gone' | 'limit';
  phraseId?: string;
  category?: string;
  openedAt?: number; // opened from the notification or seen in the app
  openedVia?: 'push' | 'app';
  reply?: string;
  replyKey?: string;
  plannedAt?: number;
  repliedAt?: number;
}

export type RequestStatus = 'sent' | 'read' | 'accepted' | 'in_progress' | 'done' | 'declined';

export interface HomeRequest {
  id: string;
  from: MemberId;
  to: MemberId;
  text: string;
  status: RequestStatus;
  at: number;
  updatedAt: number;
  convertedTo?: { kind: 'task' | 'shop'; id: string };
}

export interface Activity {
  id: string;
  by: MemberId;
  at: number;
  type: 'task' | 'product' | 'shop' | 'trip' | 'nudge' | 'request' | 'expense' | 'event' | 'meal' | 'system' | 'reward';
  text: string; // e.g. "הוריד/ה את הזבל" (without the name)
  ref?: { kind: string; id: string };
  category?: string;
}

/** Notifications log: written by the server for every push (and for in-app only ones). */
export interface Notice {
  id: string;
  to: MemberId;
  title: string;
  body: string;
  at: number;
  url?: string;
  kind: string;
  phraseId?: string;
  pushed: boolean;
  read?: boolean;
}

// ---------- Money ----------

export interface Expense {
  id: string;
  title: string;
  amount: number;
  category: string;
  date: Day;
  dueDate?: Day;
  paidBy?: MemberId;
  split: { type: 'equal' } | { type: 'custom'; shares: Record<MemberId, number> } | { type: 'personal'; member: MemberId };
  paid: boolean;
  receipt?: string;
  notes?: string;
  remindDays?: number;
  recurringMonthly?: boolean;
  remindedFor?: Day;
  demo?: boolean;
  createdAt: number;
}

// ---------- Calendar ----------

export type EventType = 'appointment' | 'family' | 'birthday' | 'anniversary' | 'vacation' | 'pro' | 'couple' | 'shopping' | 'payment' | 'other';

export interface CalEvent {
  id: string;
  title: string;
  type: EventType;
  date: Day;
  endDate?: Day;
  time?: string;
  member?: MemberId | 'both';
  repeat?: 'none' | 'weekly' | 'monthly' | 'yearly';
  remindMin?: number; // minutes before (or 0 = morning of)
  notes?: string;
  remindedFor?: Day;
  demo?: boolean;
  createdAt: number;
}

// ---------- Maintenance ----------

export interface Appliance {
  id: string;
  name: string;
  model?: string;
  photo?: string;
  purchaseDate?: Day;
  price?: number;
  warrantyUntil?: Day;
  invoice?: string;
  manualUrl?: string;
  pro?: { name?: string; phone?: string };
  history: { day: Day; text: string; cost?: number; by?: MemberId }[];
  notes?: string;
  warrantyReminded?: boolean;
  demo?: boolean;
  createdAt: number;
}

// ---------- Meals ----------

export interface Recipe {
  id: string;
  name: string;
  emoji?: string;
  photo?: string;
  servings: number;
  minutes: number;
  ingredients: { name: string; qty?: string; productId?: string }[];
  steps: string;
  favorite?: boolean;
  demo?: boolean;
  createdAt: number;
}

export interface MealPlan {
  id: string; // `${day}:${slot}`
  day: Day;
  slot: 'breakfast' | 'lunch' | 'dinner' | 'prep';
  recipeId?: string;
  text?: string;
  cook?: MemberId | 'both';
}

// ---------- Fun ----------

export interface Reward {
  id: string;
  title: string;
  emoji?: string;
  cost: number;
  redemptions: { by: MemberId; at: number }[];
  createdAt: number;
}

export interface PhraseOverride {
  id: string; // built-in phrase id, or custom id
  scenario?: string;
  text?: string; // custom or edited text
  level?: NagLevel;
  custom?: boolean;
  favorite?: boolean;
  disabled?: boolean;
  deleted?: boolean;
}

export interface WeekSummary {
  id: string; // week start day
  week: Day;
  counts: Record<MemberId, number>;
  shares: Record<MemberId, number>;
  minutes: Record<MemberId, number>;
  compliance: Record<MemberId, number | null>;
  late: Record<MemberId, number>;
  open: Record<MemberId, number>;
  leader?: MemberId;
  streak: number;
  scenario: string;
  lines: Record<MemberId, { title: string; body: string; phraseId?: string }>;
  spent: number;
  createdAt: number;
}

/** Per-member device preferences that sync (home card order etc.). */
export interface MemberPrefs {
  id: MemberId;
  homeOrder?: string[];
  homeHidden?: string[];
  theme?: 'auto' | 'light' | 'dark';
  favoriteProducts?: string[];
}

/** Photos are their own records (referenced by id) so big images don't ride along every small patch. */
export interface Photo {
  id: string;
  data: string; // compressed JPEG data URL
  by?: MemberId;
  at: number;
}

export interface KindMap {
  household: Household;
  member: Member;
  prefs: MemberPrefs;
  product: Product;
  shop: ShopItem;
  trip: ShopTrip;
  list: ShopList;
  task: Task;
  done: Completion;
  nudge: Nudge;
  request: HomeRequest;
  activity: Activity;
  notice: Notice;
  expense: Expense;
  event: CalEvent;
  appliance: Appliance;
  recipe: Recipe;
  meal: MealPlan;
  reward: Reward;
  phrase: PhraseOverride;
  summary: WeekSummary;
  photo: Photo;
}

export type Kind = keyof KindMap;
export const KINDS: Kind[] = ['household', 'member', 'prefs', 'product', 'shop', 'trip', 'list', 'task', 'done', 'nudge', 'request', 'activity', 'notice', 'expense', 'event', 'appliance', 'recipe', 'meal', 'reward', 'phrase', 'summary', 'photo'];

// ---------- Sync protocol ----------

export type OpType = 'put' | 'patch' | 'del' | 'create'; // create = put only if it does not exist yet

export interface Op {
  opId: string;
  kind: Kind;
  id: string;
  type: OpType;
  data?: Record<string, unknown>;
  ts: number;
  by: MemberId;
}

export interface SyncRecord {
  kind: Kind;
  id: string;
  data: Record<string, unknown> | null; // null = deleted
  v: number; // server sequence of the last change
  at: number;
  by?: MemberId;
}
