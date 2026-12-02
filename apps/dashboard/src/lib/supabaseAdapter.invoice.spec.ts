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

import { assignSequentialInvoiceNumbers, handleSupabaseAdapter } from './supabaseAdapter';

describe('sequential invoice numbering', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('never resets to INV-SPARK-001 when active stays are fetched alongside existing checked-out invoices', () => {
    const activeReservations = [
      { id: 'res-active-2', created_at: '2026-11-30T10:00:00Z' },
      { id: 'res-active-1', created_at: '2026-11-29T10:00:00Z' },
    ];
    const allInvoices = [
      { reservation_id: 'res-old-1', invoice_number: 'INV-SPARK-001' },
      { reservation_id: 'res-old-2', invoice_number: 'INV-SPARK-002' },
    ];

    const map = assignSequentialInvoiceNumbers(activeReservations, allInvoices, []);
    expect(map.get('res-active-1')).toBe('INV-SPARK-003');
    expect(map.get('res-active-2')).toBe('INV-SPARK-004');
  });

  it('preserves existing invoice numbers and avoids collisions with earlier stays', () => {
    const reservations = [
      { id: 'res-1', created_at: '2026-11-28T10:00:00Z' },
      { id: 'res-2', created_at: '2026-11-29T10:00:00Z' },
      { id: 'res-3', created_at: '2026-11-30T10:00:00Z' },
    ];
    const invoices = [
      { reservation_id: 'res-1', invoice_number: 'INV-SPARK-002' },
      { reservation_id: 'res-2', invoice_number: 'INV-SPARK-001' },
    ];

    const map = assignSequentialInvoiceNumbers(reservations, invoices, []);
    expect(map.get('res-1')).toBe('INV-SPARK-002');
    expect(map.get('res-2')).toBe('INV-SPARK-001');
    expect(map.get('res-3')).toBe('INV-SPARK-003');
  });

  it('assigns maxSeq + 1 on checkout when complete_stay_checkout emits legacy non-sequential format and sequence RPC is missing', async () => {
    const patchCalls: Array<{ path: string; body: unknown }> = [];

    mocks.supabaseFetch.mockImplementation(async (path: string, options?: RequestInit) => {
      if (path === '/rpc/complete_stay_checkout') {
        return { success: true, reservation_id: 'res-3', invoice_number: 'INV-SPARK-2026-2001-ABCD' };
      }
      if (path === '/invoices?reservation_id=eq.res-3&limit=1') {
        return [{ id: 'inv-3', reservation_id: 'res-3', invoice_number: 'INV-SPARK-2026-2001-ABCD' }];
      }
      if (path === '/rpc/get_next_spark_invoice_number') {
        throw new Error('Could not find the function public.get_next_spark_invoice_number');
      }
      if (path.startsWith('/invoices?select=invoice_number')) {
        return [
          { invoice_number: 'INV-SPARK-001' },
          { invoice_number: 'INV-SPARK-002' },
          { invoice_number: 'INV-SPARK-2026-2001-ABCD' },
        ];
      }
      if (path === '/invoices?reservation_id=eq.res-3' && options?.method === 'PATCH') {
        patchCalls.push({ path, body: JSON.parse(String(options.body)) });
        return [{ id: 'inv-3', invoice_number: 'INV-SPARK-003' }];
      }
      if (path.startsWith('/reservations?select=')) {
        return [
          {
            id: 'res-3',
            status: 'checked_out',
            arrival_date: '2026-11-29',
            departure_date: '2026-11-30',
            nights: 1,
            total_amount: 1600,
            guest: { first_name: 'Test', last_name: 'Guest' },
            room: { number: '2001' },
            room_type: { name: 'Deluxe Room' },
          },
        ];
      }
      if (path.startsWith('/invoices?select=*')) {
        return [{ id: 'inv-3', reservation_id: 'res-3', invoice_number: 'INV-SPARK-003', total_amount: 1600 }];
      }
      return [];
    });

    const config: AxiosRequestConfig = {
      method: 'post',
      url: '/v1/stays/res-3/checkout',
      params: { propertyId: 'a0000001-0000-4000-a000-000000000001' },
      data: { finalPayment: 1600, paymentMethod: 'Cash', nights: 1, pricePerNight: 1600 },
    };

    const res = await handleSupabaseAdapter(config);
    expect(patchCalls).toEqual([
      { path: '/invoices?reservation_id=eq.res-3', body: { invoice_number: 'INV-SPARK-003' } },
    ]);
    expect(res.data.stay.billNumber).toBe('INV-SPARK-003');
  });

  it('uses get_next_spark_invoice_number RPC when deployed', async () => {
    mocks.supabaseFetch.mockImplementation(async (path: string) => {
      if (path === '/rpc/complete_stay_checkout') {
        return { success: true, reservation_id: 'res-4', invoice_number: 'INV-SPARK-004' };
      }
      if (path === '/invoices?reservation_id=eq.res-4&limit=1') {
        return [{ id: 'inv-4', reservation_id: 'res-4', invoice_number: 'INV-SPARK-004' }];
      }
      if (path.startsWith('/reservations?select=')) {
        return [
          {
            id: 'res-4',
            status: 'checked_out',
            arrival_date: '2026-11-30',
            departure_date: '2026-12-01',
            nights: 1,
            total_amount: 1600,
            guest: { first_name: 'Next', last_name: 'Guest' },
            room: { number: '2002' },
            room_type: { name: 'Executive Room' },
          },
        ];
      }
      if (path.startsWith('/invoices?select=*')) {
        return [{ id: 'inv-4', reservation_id: 'res-4', invoice_number: 'INV-SPARK-004', total_amount: 1600 }];
      }
      return [];
    });

    const res = await handleSupabaseAdapter({
      method: 'post',
      url: '/v1/stays/res-4/checkout',
      params: { propertyId: 'a0000001-0000-4000-a000-000000000001' },
      data: { finalPayment: 1600, paymentMethod: 'UPI', nights: 1, pricePerNight: 1600 },
    });

    expect(res.data.stay.billNumber).toBe('INV-SPARK-004');
  });
});
