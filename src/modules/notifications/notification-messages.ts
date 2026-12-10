import { BookingStatus, EXPERT_DECLINED_REASON } from '../../common/enums';

export interface PushMessage {
  title: string;
  body: string;
  data: Record<string, string>;
}

interface BookingLike {
  id: string;
  status: BookingStatus;
  expertId: string | null;
  cancelReason?: string | null;
}

/** What the customer is told when her booking reaches a status (null = no push). */
export function customerMessage(booking: BookingLike): PushMessage | null {
  const data = { type: 'booking', bookingId: booking.id, status: booking.status };
  switch (booking.status) {
    case BookingStatus.CONFIRMED:
      return { title: 'تم تأكيد حجزج ✓', body: 'الخبيرة قبلت طلبج، تابعي حجزج من التطبيق.', data };
    case BookingStatus.ON_THE_WAY:
      return {
        title: 'الخبيرة بالطريق إلج 🚗',
        body: 'تقدرين تتابعينها مباشرة على الخريطة.',
        data,
      };
    case BookingStatus.ARRIVED:
      return { title: 'الخبيرة وصلت 🎉', body: 'استقبليها، الخدمة هسه تبدأ.', data };
    case BookingStatus.COMPLETED:
      return { title: 'اكتملت الخدمة 💛', body: 'عساها عجبتج! قيّمي تجربتج.', data };
    case BookingStatus.REJECTED:
      return { title: 'اعتذرت الخبيرة', body: 'ما قدرت تلبّي طلبج، تگدرين تحجزين من جديد.', data };
    case BookingStatus.CANCELLED:
      return booking.cancelReason === EXPERT_DECLINED_REASON
        ? { title: 'اعتذرت الخبيرة', body: 'انلغى الطلب، تگدرين تحجزين من جديد.', data }
        : { title: 'انلغى الحجز', body: 'تم إلغاء حجزج.', data };
    default:
      return null;
  }
}

/** What the assigned expert is told (null = no push). */
export function expertMessage(booking: BookingLike): PushMessage | null {
  const data = { type: 'booking', bookingId: booking.id, status: booking.status };
  if (!booking.expertId) return null;
  switch (booking.status) {
    case BookingStatus.PENDING:
      return { title: 'عندج حجز جديد 🌸', body: 'طلب جديد بانتظار قبولج.', data };
    case BookingStatus.CANCELLED:
      // She declined it herself: nothing to tell her.
      return booking.cancelReason === EXPERT_DECLINED_REASON
        ? null
        : { title: 'انلغى حجز', body: 'الزبونة ألغت الحجز.', data };
    default:
      return null;
  }
}

export const offerMessage = (): PushMessage => ({
  title: 'طلب جديد قريب منج 🌸',
  body: 'اقبليه بسرعة قبل ما يروح لخبيرة ثانية.',
  data: { type: 'offer' },
});
