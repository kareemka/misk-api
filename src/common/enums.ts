export enum UserRole {
  CUSTOMER = 'customer',
  EXPERT = 'expert',
  ADMIN = 'admin',
}

export enum UserStatus {
  ACTIVE = 'active',
  BLOCKED = 'blocked',
}

export enum ExpertStatus {
  PENDING = 'pending',
  APPROVED = 'approved',
  REJECTED = 'rejected',
  SUSPENDED = 'suspended',
}

/** Stored as the cancel reason when the assigned expert declines a request. */
export const EXPERT_DECLINED_REASON = 'اعتذرت الخبيرة';

export enum BookingStatus {
  PENDING = 'pending',
  CONFIRMED = 'confirmed',
  /** The expert left for the customer's address (live tracking is on). */
  ON_THE_WAY = 'on_the_way',
  ARRIVED = 'arrived',
  IN_PROGRESS = 'in_progress',
  COMPLETED = 'completed',
  CANCELLED = 'cancelled',
  REJECTED = 'rejected',
}

/** Where a booking is in the automatic expert search. */
export enum DispatchState {
  NONE = 'none',
  SEARCHING = 'searching',
  ASSIGNED = 'assigned',
  EXHAUSTED = 'exhausted',
}

export enum OfferStatus {
  OFFERED = 'offered',
  ACCEPTED = 'accepted',
  DECLINED = 'declined',
  EXPIRED = 'expired',
  CANCELLED = 'cancelled',
}

/** All 18 governorates of Iraq (Arabic). Used to recognise where a map point is. */
export const ALL_GOVERNORATES = [
  'بغداد',
  'البصرة',
  'نينوى',
  'أربيل',
  'السليمانية',
  'دهوك',
  'كركوك',
  'الأنبار',
  'بابل',
  'كربلاء',
  'النجف',
  'واسط',
  'ميسان',
  'ذي قار',
  'المثنى',
  'القادسية',
  'صلاح الدين',
  'ديالى',
] as const;

/** Governorates the service currently operates in. Add more here to expand. */
export const GOVERNORATES = [
  'بغداد',
  'بابل',
] as const satisfies readonly (typeof ALL_GOVERNORATES)[number][];

/** Baghdad districts the service currently covers. */
/** Rough bounding box of Iraq, used to reject nonsense coordinates. */
export const IRAQ_BOUNDS = { minLat: 29, maxLat: 37.5, minLng: 38.7, maxLng: 48.8 } as const;

export const BAGHDAD_AREAS = [
  'المنصور',
  'الكرادة',
  'الجادرية',
  'زيونة',
  'اليرموك',
  'الأعظمية',
  'الكاظمية',
  'حي الجامعة',
  'الدورة',
  'بغداد الجديدة',
  'الغزالية',
  'شارع فلسطين',
] as const;

/** Quick tags a customer can attach to a rating. */
export const RATING_TAGS = [
  'punctual',
  'clean',
  'professional',
  'friendly',
  'quality',
  'value',
] as const;
export type RatingTag = (typeof RATING_TAGS)[number];
