import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AxiosRequestConfig } from 'axios';

const mocks = vi.hoisted(() => ({
  supabaseFetch: vi.fn(),
}));

vi.mock('./supabase', () => ({
  supabaseFetch: mocks.supabaseFetch,
  supabaseUploadObject: vi.fn(),
  supabaseCreateSignedUrl: vi.fn(),
  getStoredSupabaseSession: vi.fn(() => null),
}));

import { handleSupabaseAdapter } from './supabaseAdapter';

const PROPERTY_ID = 'a0000001-0000-4000-a000-000000000001';

describe('supabaseAdapter reports endpoints', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.supabaseFetch.mockImplementation(async (path: string) => {
      if (path.startsWith('/rooms?')) {
        return [
          { id: 'r1', number: '101', status: 'occupied', room_type: { id: 'rt1', name: 'Deluxe' } },
          { id: 'r2', number: '102', status: 'vacant_clean', room_type: { id: 'rt1', name: 'Deluxe' } },
          { id: 'r3', number: '103', status: 'vacant_clean', room_type: { id: 'rt1', name: 'Deluxe' } },
          { id: 'r4', number: '104', status: 'out_of_order', room_type: { id: 'rt1', name: 'Deluxe' } },
        ];
      }
      if (path.startsWith('/room_types?')) return [];
      if (path.startsWith('/reservations?select=id,room_id')) return [];
      if (path.startsWith('/reservations?select=id,arrival_date')) {
        return [
          {
            id: 'res-1',
            arrival_date: '2026-12-01',
            departure_date: '2026-12-03',
            nights: 2,
            total_amount: 4000,
            base_amount: 3800,
            extra_charges: 200,
            tax_amount: 190,
            status: 'checked_in',
            created_at: '2026-12-01T06:00:00Z',
            checked_in_at: '2026-12-01T07:00:00Z',
          },
        ];
      }
      if (path.startsWith('/folios?')) {
        return [{ id: 'f1', reservation_id: 'res-1', total_charges: 4000, total_payments: 1500, balance: 2500, status: 'open' }];
      }
      if (path.startsWith('/payments?')) {
        return [
          {
            id: 'p1',
            reservation_id: 'res-1',
            amount: 1500,
            payment_method: 'upi',
            status: 'paid',
            paid_at: '2026-12-02T09:00:00Z',
          },
        ];
      }
      if (path.startsWith('/invoices?')) return [];
      if (path.startsWith('/audit_logs?')) return [];
      return [];
    });
  });

  it('returns nested kpis and revenueByType for financial-summary', async () => {
    const res = await handleSupabaseAdapter({
      method: 'get',
      url: '/v1/reports/financial-summary',
      params: { propertyId: PROPERTY_ID, date: '2026-12-02' },
    } as AxiosRequestConfig);

    expect(res.data.kpis).toBeDefined();
    expect(res.data.kpis.adr).toBe(1900);
    expect(res.data.kpis.occupancyRate).toBeCloseTo(1 / 3, 3);
    expect(res.data.kpis.revpar).toBeCloseTo(633.27, 1);
    expect(res.data.kpis.pendingPayments).toBe(2500);
    expect(res.data.revenueByType).toMatchObject({
      room_revenue: 1900,
      extra_charges: 100,
      collected_on_date: 1500,
      outstanding_balance: 2500,
    });
  });

  it('returns occupancy, daily-revenue, trial-balance, occupancy-trend, pickup, and booking-pace', async () => {
    const occ = await handleSupabaseAdapter({
      method: 'get',
      url: '/v1/reports/occupancy',
      params: { propertyId: PROPERTY_ID, date: '2026-12-02' },
    });
    expect(occ.data.occupiedRooms).toBe(1);
    expect(occ.data.availableRooms).toBe(3);
    expect(occ.data.outOfOrder).toBe(1);

    const dailyRev = await handleSupabaseAdapter({
      method: 'get',
      url: '/v1/reports/daily-revenue',
      params: { propertyId: PROPERTY_ID, date: '2026-12-02' },
    });
    expect(dailyRev.data.revenue.room).toBe(1900);
    expect(dailyRev.data.payments.upi).toBe(1500);

    const tb = await handleSupabaseAdapter({
      method: 'get',
      url: '/v1/reports/trial-balance',
      params: { propertyId: PROPERTY_ID, date: '2026-12-02' },
    });
    expect(tb.data.ledgers.deposit.netActivity).toBe('1500.00');
    expect(tb.data.ledgers.guest.closing).toBe('2500.00');

    const trend = await handleSupabaseAdapter({
      method: 'get',
      url: '/v1/reports/occupancy-trend',
      params: { propertyId: PROPERTY_ID, startDate: '2026-12-01', endDate: '2026-12-02' },
    });
    expect(trend.data.daily).toHaveLength(2);
    expect(trend.data.daily[1].roomsSold).toBe(1);

    const pickup = await handleSupabaseAdapter({
      method: 'get',
      url: '/v1/reports/pickup',
      params: { propertyId: PROPERTY_ID, stayDate: '2026-12-02', from: '2026-12-01', to: '2026-12-02' },
    });
    expect(pickup.data.current.roomNights).toBe(1);

    const pace = await handleSupabaseAdapter({
      method: 'get',
      url: '/v1/reports/booking-pace',
      params: { propertyId: PROPERTY_ID, startDate: '2026-12-01', endDate: '2026-12-02' },
    });
    expect(pace.data.summary.totalNewBookings).toBe(1);
  });
});
