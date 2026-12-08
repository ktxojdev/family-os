import { z } from 'zod';

export type ProfileRole = 'parent' | 'child' | 'member';

export interface Profile {
  id: string;
  name: string;
  role: ProfileRole;
  color: string;
  avatar: string;
  starBalance: number;
  sortOrder: number;
  createdAt: string;
}

export type CalendarProviderType = 'local' | 'google' | 'icloud' | 'outlook' | 'ics';

export interface CalendarAccount {
  id: string;
  provider: CalendarProviderType;
  displayName: string;
  accountIdentifier: string;
  calendarUrl?: string | null;
  color: string;
  defaultProfileId?: string | null;
  enabled: boolean;
  readOnly: boolean;
  lastSyncedAt?: string | null;
  lastError?: string | null;
  createdAt: string;
}

export interface CalendarEvent {
  id: string;
  accountId: string | null;
  externalId?: string | null;
  uid?: string | null;
  title: string;
  description: string;
  location: string;
  startAt: string; // ISO 8601
  endAt: string;   // ISO 8601
  allDay: boolean;
  rrule?: string | null;
  color?: string | null;
  profileIds: string[];
  category: string;
  isRecurringInstance?: boolean;
  masterEventId?: string;
  provider?: CalendarProviderType;
  readOnly?: boolean;
  updatedAt: string;
}

export type RoutinePeriod = 'morning' | 'afternoon' | 'evening' | 'bedtime';

export interface RoutineStep {
  id: string;
  routineId: string;
  title: string;
  icon: string;
  timerSeconds: number | null;
  starValue: number;
  sortOrder: number;
  completedToday?: boolean;
}

export interface Routine {
  id: string;
  profileId: string;
  title: string;
  period: RoutinePeriod;
  activeDays: number[]; // 0=Sun..6=Sat
  steps: RoutineStep[];
}

export type ChoreFrequency = 'daily' | 'weekdays' | 'weekly' | 'rotating';

export interface Chore {
  id: string;
  title: string;
  description: string;
  icon: string;
  frequency: ChoreFrequency;
  daysOfWeek: number[]; // 0..6
  assignedProfileIds: string[];
  currentRotationIndex: number;
  starValue: number;
  requiresApproval: boolean;
  dueTime?: string | null; // HH:mm
  completedForDate?: Record<string, 'pending' | 'approved'>; // profileId -> status for queried date
}

export interface ChoreApprovalItem {
  id: string;
  choreId: string;
  choreTitle: string;
  profileId: string;
  profileName: string;
  dateKey: string;
  starValue: number;
  status: 'pending' | 'approved' | 'rejected';
  completedAt: string;
}

export interface Reward {
  id: string;
  title: string;
  description: string;
  icon: string;
  starCost: number;
  requiresApproval: boolean;
  createdAt: string;
}

export interface RewardRedemption {
  id: string;
  rewardId: string;
  rewardTitle: string;
  profileId: string;
  profileName: string;
  starCost: number;
  status: 'pending' | 'approved' | 'rejected';
  createdAt: string;
}

export interface StarLedgerEntry {
  id: string;
  profileId: string;
  delta: number;
  reason: string;
  sourceType: 'chore' | 'routine' | 'reward' | 'manual';
  createdAt: string;
}

export type GroceryAisle =
  | 'Produce'
  | 'Meat & Seafood'
  | 'Dairy & Eggs'
  | 'Bakery'
  | 'Pantry & Dry Goods'
  | 'Frozen'
  | 'Spices & Condiments'
  | 'Beverages'
  | 'Household & Other';

export interface ParsedIngredient {
  raw: string;
  quantity: number | null;
  unit: string;
  item: string;
  aisle: GroceryAisle;
}

export interface Recipe {
  id: string;
  title: string;
  sourceUrl?: string | null;
  imageUrl?: string | null;
  prepMins?: number | null;
  cookMins?: number | null;
  servings: number;
  tags: string[];
  ingredients: ParsedIngredient[];
  instructions: string[];
  notes: string;
  createdAt: string;
}

export type MealSlot = 'breakfast' | 'lunch' | 'dinner' | 'snack';

export interface MealPlanEntry {
  id: string;
  dateKey: string; // YYYY-MM-DD
  slot: MealSlot;
  recipeId?: string | null;
  customTitle?: string | null;
  recipeTitle?: string | null;
  recipeImageUrl?: string | null;
  notes: string;
  servings: number;
}

export type ListKind = 'grocery' | 'todo' | 'packing' | 'custom';

export interface TaskList {
  id: string;
  name: string;
  kind: ListKind;
  icon: string;
  color: string;
  itemCount?: number;
  uncheckedCount?: number;
  createdAt: string;
}

export interface TaskListItem {
  id: string;
  listId: string;
  text: string;
  quantity: number | null;
  unit: string;
  aisle: GroceryAisle | null;
  checked: boolean;
  assignedProfileId?: string | null;
  sourceNote?: string | null;
  createdAt: string;
}

export interface StickyNote {
  id: string;
  authorProfileId?: string | null;
  content: string;
  color: string;
  pinned: boolean;
  updatedAt: string;
}

export interface CountdownEvent {
  id: string;
  title: string;
  targetDate: string; // YYYY-MM-DD
  icon: string;
  isAnnualBirthday: boolean;
  birthYear?: number | null;
  color: string;
}

export interface MediaItem {
  id: string;
  source: 'upload' | 'local_folder' | 'immich';
  mediaType: 'photo' | 'video';
  url: string;
  caption: string;
  favorite: boolean;
  createdAt: string;
}

export interface MagicExtractedEvent {
  title: string;
  startAt: string;
  endAt: string;
  allDay: boolean;
  location?: string;
  description?: string;
  suggestedProfileNames?: string[];
}

export interface MagicExtractedTask {
  text: string;
  listKind: 'todo' | 'grocery';
}

export interface MagicImportExtraction {
  summary: string;
  events: MagicExtractedEvent[];
  tasks: MagicExtractedTask[];
  meals: { dateKey: string; slot: MealSlot; title: string }[];
}

export interface MagicImportRecord {
  id: string;
  sourceType: 'text' | 'image' | 'email';
  title: string;
  rawText: string;
  imageUrl?: string | null;
  extraction: MagicImportExtraction;
  status: 'pending' | 'approved' | 'dismissed';
  createdAt: string;
}

export interface ScheduleConflict {
  eventA: { id: string; title: string; startAt: string; endAt: string };
  eventB: { id: string; title: string; startAt: string; endAt: string };
  sharedProfileIds: string[];
  overlapMinutes: number;
}

export interface WeatherSummary {
  locationName: string;
  latitude: number;
  longitude: number;
  temperature: number;
  feelsLike: number;
  unit: 'fahrenheit' | 'celsius';
  conditionCode: number;
  conditionLabel: string;
  high: number;
  low: number;
  humidity: number;
  windSpeed: number;
  sunrise: string;
  sunset: string;
  hourly: { time: string; temp: number; code: number; precipProb: number }[];
  daily: { date: string; high: number; low: number; code: number; label: string; precipProb: number }[];
  fetchedAt: string;
}

export interface HomeAssistantEntity {
  entityId: string;
  domain: 'light' | 'switch' | 'climate' | 'lock' | 'sensor' | 'camera' | 'media_player' | 'other';
  friendlyName: string;
  state: string;
  attributes: Record<string, unknown>;
}

export interface HouseholdSettings {
  householdName: string;
  setupCompleted: boolean;
  colorSeed: 'blue' | 'sage' | 'violet' | 'terracotta' | 'custom';
  customPrimaryHex: string;
  customSurfaceHex: string;
  cardGlassOpacity: number;
  wallpaperType: 'none' | 'preset' | 'media' | 'url';
  wallpaperValue: string;
  wallpaperBlur: number;
  wallpaperDim: number;
  themeMode: 'dark' | 'light' | 'auto';
  dayStartHour: number;
  nightStartHour: number;
  nightDimPercent: number;
  screensaverIdleSeconds: number;
  screensaverSlideSeconds: number;
  timeFormat: '12h' | '24h';
  weatherLat: number;
  weatherLon: number;
  weatherCity: string;
  weatherUnit: 'fahrenheit' | 'celsius';
  localMediaFolder: string;
  hasParentPin: boolean;
  aiProvider: 'jules_cloud' | 'none' | 'ollama' | 'gemini' | 'openai';
  ollamaUrl: string;
  ollamaModel: string;
  geminiModel: string;
  hasGeminiKey: boolean;
  openaiBaseUrl: string;
  openaiModel: string;
  hasOpenaiKey: boolean;
  googleClientId: string;
  hasGoogleSecret: boolean;
  outlookClientId: string;
  outlookTenantId: string;
  hasOutlookSecret: boolean;
  homeAssistantUrl: string;
  hasHomeAssistantToken: boolean;
  homeAssistantPinnedEntities: string[];
  imapHost: string;
  imapPort: number;
  imapUser: string;
  hasImapPass: boolean;
  imapEnabled: boolean;
  adsEnabled: boolean;
  adsterraKey: string;
  donationUrl: string;
  donationLabel: string;
  proCheckoutUrl: string;
  proUnlocked: boolean;
  proPlan: 'free' | 'plus_monthly' | 'lifetime';
}

export interface SystemInfo {
  platform: string;
  isLinuxAppliance: boolean;
  hostname: string;
  lanUrls: string[];
  pairingQrDataUrl: string;
  uptimeSeconds: number;
  dbSizeBytes: number;
  mediaCount: number;
  brightnessPercent: number;
  screenRotation: 'normal' | 'left' | 'right' | 'inverted';
}

export type DeviceRole = 'wall_display' | 'tablet' | 'phone' | 'desktop';

export interface ConnectedDevice {
  id: string;
  name: string;
  deviceType: DeviceRole;
  room: string;
  userAgent: string;
  online: boolean;
  lastSeenAt: string;
  createdAt: string;
}

export interface DevicePairingSession {
  code: string;
  expiresAt: string;
  pairUrl: string;
  qrDataUrl: string;
}

export interface WifiNetworkInfo {
  ssid: string;
  signal: number;
  security: string;
  active: boolean;
}

export type DeviceRemoteCommand =
  | { kind: 'navigate'; tab: string }
  | { kind: 'screensaver'; active: boolean }
  | { kind: 'wake' }
  | { kind: 'chime'; message: string; sender?: string };

export type WsMessage =
  | { type: 'connected'; timestamp: string }
  | { type: 'invalidate'; scopes: string[]; reason?: string }
  | { type: 'screensaver'; active: boolean }
  | { type: 'toast'; title: string; message?: string }
  | {
      type: 'device_command';
      targetDeviceId: string; // '*' for all devices
      command: DeviceRemoteCommand;
    }
  | {
      type: 'announcement';
      id: string;
      message: string;
      sender: string;
      createdAt: string;
    };

export const CreateEventSchema = z.object({
  accountId: z.string().nullable().optional(),
  title: z.string().min(1),
  description: z.string().default(''),
  location: z.string().default(''),
  startAt: z.string(),
  endAt: z.string(),
  allDay: z.boolean().default(false),
  rrule: z.string().nullable().optional(),
  color: z.string().nullable().optional(),
  profileIds: z.array(z.string()).default([]),
  category: z.string().default('general'),
});
