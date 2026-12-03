import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AxiosRequestConfig } from 'axios';

const mocks = vi.hoisted(() => ({
  supabaseFetch: vi.fn(),
  getStoredSupabaseSession: vi.fn(),
}));

vi.mock('./supabase', () => ({
  supabaseFetch: mocks.supabaseFetch,
  supabaseUploadObject: vi.fn(),
  supabaseCreateSignedUrl: vi.fn(),
  getStoredSupabaseSession: mocks.getStoredSupabaseSession,
}));

import { handleSupabaseAdapter } from './supabaseAdapter';

const PROPERTY_ID = 'a0000001-0000-4000-a000-000000000001';

describe('supabaseAdapter admin-only delete for invoices, stays & guests', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.supabaseFetch.mockResolvedValue([]);
  });

  it('rejects unauthenticated delete requests with 401', async () => {
    mocks.getStoredSupabaseSession.mockReturnValue(null);
    await expect(
      handleSupabaseAdapter({
        method: 'delete',
        url: '/v1/stays/res-1',
        params: { propertyId: PROPERTY_ID },
      } as AxiosRequestConfig)
    ).rejects.toMatchObject({ status: 401 });
  });

  it('blocks managers from deleting invoices/stays or guests with 403', async () => {
    mocks.getStoredSupabaseSession.mockReturnValue({
      access_token: 'tok',
      user: { id: 'mgr-1', email: 'manager@sparkhotel.com', app_metadata: { role: 'manager' } },
    });

    await expect(
      handleSupabaseAdapter({
        method: 'delete',
        url: '/v1/stays/res-1',
        params: { propertyId: PROPERTY_ID },
      } as AxiosRequestConfig)
    ).rejects.toMatchObject({ status: 403 });

    await expect(
      handleSupabaseAdapter({
        method: 'delete',
        url: '/v1/guests/guest-1',
        params: { propertyId: PROPERTY_ID },
      } as AxiosRequestConfig)
    ).rejects.toMatchObject({ status: 403 });
  });

  it('allows admin to cascade-delete invoice, folio, payments, stay, free the room, and optionally delete guest', async () => {
    mocks.getStoredSupabaseSession.mockReturnValue({
      access_token: 'tok',
      user: { id: 'admin-1', email: 'admin@sparkhotel.com', app_metadata: { role: 'hotel_admin' } },
    });

    const deletedPaths: string[] = [];
    const patchedCalls: Array<{ path: string; body: any }> = [];

    mocks.supabaseFetch.mockImplementation(async (path: string, options?: RequestInit) => {
      const method = options?.method || 'GET';
      if (path === '/reservations?id=eq.res-1&limit=1') {
        return [{ id: 'res-1', guest_id: 'guest-1', room_id: 'room-1', booking_id: 'bkg-1', total_amount: 2000 }];
      }
      if (path === '/folios?select=id&reservation_id=eq.res-1') {
        return [{ id: 'folio-1' }];
      }
      if (path.startsWith('/payments?select=id')) {
        return [{ id: 'pay-1' }];
      }
      if (method === 'DELETE') {
        deletedPaths.push(path);
        return [];
      }
      if (method === 'PATCH') {
        patchedCalls.push({ path, body: JSON.parse(String(options?.body || '{}')) });
        return [];
      }
      return [];
    });

    const res = await handleSupabaseAdapter({
      method: 'delete',
      url: '/v1/stays/res-1',
      params: { propertyId: PROPERTY_ID, deleteGuest: true },
    } as AxiosRequestConfig);

    expect(res.data).toMatchObject({
      success: true,
      deletedStayId: 'res-1',
      deletedGuest: true,
      freedRoomId: 'room-1',
    });
    expect(deletedPaths).toContain('/invoices?reservation_id=eq.res-1');
    expect(deletedPaths).toContain('/payments?reservation_id=eq.res-1');
    expect(deletedPaths).toContain('/folios?reservation_id=eq.res-1');
    expect(deletedPaths).toContain('/reservations?id=eq.res-1');
    expect(deletedPaths).toContain('/guest_documents?guest_id=eq.guest-1');
    expect(deletedPaths).toContain('/guests?id=eq.guest-1');
    expect(patchedCalls).toContainEqual({
      path: '/rooms?id=eq.room-1',
      body: { status: 'vacant_clean' },
    });
  });

  it('allows admin to delete guest profile and clean up linked records via DELETE /v1/guests/:id', async () => {
    mocks.getStoredSupabaseSession.mockReturnValue({
      access_token: 'tok',
      user: { id: 'admin-1', email: 'admin@sparkhotel.com', app_metadata: { role: 'admin' } },
    });

    const deletedPaths: string[] = [];
    mocks.supabaseFetch.mockImplementation(async (path: string, options?: RequestInit) => {
      const method = options?.method || 'GET';
      if (path === '/reservations?select=id&guest_id=eq.guest-9') {
        return [];
      }
      if (method === 'DELETE') {
        deletedPaths.push(path);
        return [];
      }
      return [];
    });

    const res = await handleSupabaseAdapter({
      method: 'delete',
      url: '/v1/guests/guest-9',
      params: { propertyId: PROPERTY_ID },
    } as AxiosRequestConfig);

    expect(res.data).toMatchObject({ success: true, deletedGuestId: 'guest-9' });
    expect(deletedPaths).toContain('/guest_documents?guest_id=eq.guest-9');
    expect(deletedPaths).toContain('/guests?id=eq.guest-9');
  });
});
