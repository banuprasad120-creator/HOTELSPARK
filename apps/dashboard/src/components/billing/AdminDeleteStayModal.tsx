import { useEffect, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Trash2 } from 'lucide-react';
import { api } from '../../lib/api';
import { useProperty } from '../../context/PropertyContext';
import { useToast } from '../ui/Toast';
import Modal from '../ui/Modal';
import type { StoredStay } from '../../lib/supabaseAdapter';

interface AdminDeleteStayModalProps {
  stay: StoredStay | null;
  isOpen: boolean;
  onClose: () => void;
  onDeleted?: () => void;
}

/**
 * Admin-only confirmation modal for deleting a mistaken invoice, folio,
 * reservation/stay, and optionally the linked guest profile & ID details.
 */
export default function AdminDeleteStayModal({
  stay,
  isOpen,
  onClose,
  onDeleted,
}: AdminDeleteStayModalProps) {
  const { propertyId } = useProperty();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [deleteGuestToo, setDeleteGuestToo] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setDeleteGuestToo(false);
    }
  }, [isOpen, stay?.id]);

  const deleteMutation = useMutation({
    mutationFn: async () => {
      if (!stay?.id) throw new Error('Stay ID is missing.');
      const res = await api.delete(`/v1/stays/${stay.id}`, {
        params: { propertyId, deleteGuest: deleteGuestToo },
      });
      return res.data;
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ['stays'] });
      queryClient.invalidateQueries({ queryKey: ['folios'] });
      queryClient.invalidateQueries({ queryKey: ['rooms'] });
      queryClient.invalidateQueries({ queryKey: ['guests'] });
      queryClient.invalidateQueries({ queryKey: ['reports'] });
      queryClient.invalidateQueries({ queryKey: ['reservations'] });
      const guestNote = data?.deletedGuest ? ' and guest profile' : '';
      toast(
        'success',
        `Deleted invoice ${stay?.billNumber || ''} for Room ${stay?.roomNumber || ''}${guestNote}.`
      );
      onClose();
      onDeleted?.();
    },
    onError: (err: any) => {
      toast('error', err?.response?.data?.message || err?.message || 'Failed to delete record.');
    },
  });

  if (!isOpen || !stay) return null;

  return (
    <Modal open={isOpen} onClose={onClose} title="Delete Mistaken Invoice & Stay (Admin)">
      <div className="space-y-4 text-xs text-telivity-navy">
        <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 flex items-start gap-2.5 text-rose-900">
          <AlertTriangle size={18} className="text-rose-600 shrink-0 mt-0.5" />
          <div>
            <p className="font-bold">Permanent Deletion</p>
            <p className="text-rose-800/90 mt-0.5">
              This will permanently remove the invoice, folio, payment ledger entries, and reservation for this stay
              {stay.stayStatus === 'in_house' ? `, and mark Room ${stay.roomNumber} Vacant Clean` : ''}.
            </p>
          </div>
        </div>

        <div className="p-3 bg-gray-50 rounded-xl border border-gray-200 space-y-1.5">
          <div className="flex justify-between">
            <span className="text-gray-500">Invoice / Folio #:</span>
            <span className="font-mono font-bold text-telivity-teal">{stay.billNumber || 'Pending'}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-gray-500">Guest Name:</span>
            <span className="font-bold">{stay.guestName}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-gray-500">Room:</span>
            <span className="font-semibold">Room {stay.roomNumber}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-gray-500">Total Bill:</span>
            <span className="font-bold">₹{(stay.totalAmount || 0).toLocaleString('en-IN')}</span>
          </div>
        </div>

        <label className="flex items-start gap-2.5 p-3 rounded-xl border border-gray-200 hover:bg-gray-50 cursor-pointer">
          <input
            type="checkbox"
            checked={deleteGuestToo}
            onChange={(e) => setDeleteGuestToo(e.target.checked)}
            className="mt-0.5 rounded border-gray-300 text-rose-600 focus:ring-rose-500"
          />
          <div>
            <span className="font-bold text-telivity-navy block">
              Also delete guest profile &amp; ID proof details
            </span>
            <span className="text-[11px] text-telivity-mid-grey">
              Removes {stay.guestName}&apos;s guest record and uploaded documents if they have no other stays.
            </span>
          </div>
        </label>

        <div className="flex justify-end gap-2 pt-2 border-t border-gray-100">
          <button
            type="button"
            onClick={onClose}
            disabled={deleteMutation.isPending}
            className="px-4 py-2 rounded-xl border border-gray-200 font-semibold text-gray-600 hover:bg-gray-50 transition"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => deleteMutation.mutate()}
            disabled={deleteMutation.isPending}
            className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold shadow-xs transition disabled:opacity-50"
          >
            <Trash2 size={14} />
            {deleteMutation.isPending
              ? 'Deleting...'
              : deleteGuestToo
                ? 'Delete Invoice & Guest'
                : 'Delete Invoice & Stay'}
          </button>
        </div>
      </div>
    </Modal>
  );
}
