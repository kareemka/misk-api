import { BookingStatus, EXPERT_DECLINED_REASON } from '../../common/enums';
import { customerMessage, expertMessage } from './notification-messages';

const booking = (
  status: BookingStatus,
  expertId: string | null = 'e1',
  cancelReason: string | null = null,
) => ({ id: 'b1', status, expertId, cancelReason });

describe('notification messages', () => {
  it('tells the customer when the expert is on her way', () => {
    const m = customerMessage(booking(BookingStatus.ON_THE_WAY));
    expect(m?.data).toEqual({ type: 'booking', bookingId: 'b1', status: 'on_the_way' });
  });

  it('stays quiet for stages the customer does not need a push for', () => {
    expect(customerMessage(booking(BookingStatus.IN_PROGRESS))).toBeNull();
    expect(customerMessage(booking(BookingStatus.PENDING))).toBeNull();
  });

  it('tells an expert about a new pending booking and about cancellations only', () => {
    expect(expertMessage(booking(BookingStatus.PENDING))).not.toBeNull();
    expect(expertMessage(booking(BookingStatus.CANCELLED))).not.toBeNull();
    expect(expertMessage(booking(BookingStatus.ARRIVED))).toBeNull();
  });

  it('has nothing to say to an expert when none is assigned', () => {
    expect(expertMessage(booking(BookingStatus.PENDING, null))).toBeNull();
  });

  it('tells the customer the expert declined, and does not echo it back to the expert', () => {
    const declined = booking(BookingStatus.CANCELLED, 'e1', EXPERT_DECLINED_REASON);
    expect(customerMessage(declined)?.title).toBe('اعتذرت الخبيرة');
    expect(expertMessage(declined)).toBeNull();
  });
});
