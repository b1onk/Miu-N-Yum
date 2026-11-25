'use client';

import Link from 'next/link';
import qrcode from 'qrcode-generator';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { orderCode } from '@/lib/order-status';
import { bankName, vietQr, type BankInfo } from '@/lib/vietqr';
import { Cat } from './cats';
import { Icon } from './icons';
import { Empty, Modal, api, dateTimeVi, money, useApi, useIsOwner, useUi } from './ui';

interface PayState {
  id: number; customer_name: string; total: number; paid_amount: number; paid_at: string | null; due: number;
  transfers: { id: number; amount: number; content: string; transferred_at: string }[];
}
const POLL_MS = 4000;

function Qr({ text }: { text: string }) {
  const { size, path } = useMemo(() => {
    const q = qrcode(0, 'M');
    q.addData(text);
    q.make();
    const n = q.getModuleCount();
    let p = '';
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (q.isDark(r, c)) p += `M${c} ${r}h1v1h-1z`;
    return { size: n, path: p };
  }, [text]);
  // Luôn đen trên nền trắng, kể cả giao diện tối, để app ngân hàng quét được
  return (
    <svg className="qr" viewBox={`-4 -4 ${size + 8} ${size + 8}`} role="img" aria-label="Mã QR chuyển khoản" shapeRendering="crispEdges">
      <rect x={-4} y={-4} width={size + 8} height={size + 8} fill="#fff" />
      <path d={path} fill="#000" />
    </svg>
  );
}

/** Thu tiền 1 đơn: QR đúng số tiền + mã đơn, tự chuyển sang "Đã trả" khi nhận được chuyển khoản. */
export function PayModal({ orderId, onClose, onPaid }: { orderId: number; onClose: () => void; onPaid: () => void }) {
  const { notify } = useUi();
  const isOwner = useIsOwner();
  const bank = useApi<{ bank: BankInfo | null }>('/api/settings/bank');
  const [s, setS] = useState<PayState | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const paid = !!s?.paid_at;
  const paidCb = useRef(onPaid);
  paidCb.current = onPaid;

  const load = useCallback(async () => {
    try {
      setS(await api<PayState>(`/api/orders/${orderId}/pay`));
      setError('');
    } catch (e) {
      setError((e as Error).message);
    }
  }, [orderId]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    if (paid) return;
    const t = setInterval(() => { if (!document.hidden) load(); }, POLL_MS);
    return () => clearInterval(t);
  }, [load, paid]);
  useEffect(() => { if (paid) paidCb.current(); }, [paid]);

  const markPaid = async (json: { method: 'cash' | 'bank'; transferId?: number }) => {
    setBusy(true);
    try {
      setS(await api<PayState>(`/api/orders/${orderId}/pay`, { method: 'POST', json }));
    } catch (e) {
      notify((e as Error).message, 'err');
      load();
    } finally {
      setBusy(false);
    }
  };

  const b = bank.data?.bank;
  const code = orderCode(orderId);
  const copy = async () => {
    if (!b || !s) return;
    const text = `${bankName(b.bin)} · ${b.account}${b.holder ? ` · ${b.holder}` : ''}\nSố tiền: ${money(s.due)}\nNội dung: ${code}`;
    try {
      await navigator.clipboard.writeText(text);
      notify('Đã chép thông tin chuyển khoản.');
    } catch {
      notify('Máy không cho chép. Hãy chép tay.', 'err');
    }
  };

  return (
    <Modal title="Thu tiền" sub={s ? `${code} · ${s.customer_name}` : undefined} wide={false} onClose={onClose}>{(close) => (
      !s ? (error ? <div className="error-box">{error}</div> : <Empty title="Đang tải…" />) : paid ? (
        <div className="saved" role="status">
          <Cat coat="cam" pose="wave" mood="love" size={100} />
          <b>Đã nhận đủ tiền</b>
          <span className="money">{money(s.total)}</span>
          <button type="button" className="btn primary full big pay-done" onClick={close}>Xong</button>
        </div>
      ) : (
        <div className="pay">
          <div className="pay-due"><span>Cần thu</span><b>{money(s.due)}</b></div>
          {s.paid_amount > 0 && <p className="hint">Đã nhận {money(s.paid_amount)} trên tổng {money(s.total)}.</p>}
          {b ? (
            <>
              <Qr text={vietQr(b, s.due, code)} />
              <div className="pay-bank">
                <b>{bankName(b.bin)} · {b.account}</b>
                {b.holder && <span>{b.holder}</span>}
                <span>Nội dung: <b>{code}</b></span>
                <button type="button" className="text-link" onClick={copy}>Chép thông tin gửi khách</button>
              </div>
            </>
          ) : bank.data && (
            <div className="callout">
              <span>{isOwner ? 'Chưa có tài khoản nhận tiền nên chưa hiện được mã QR.' : 'Chủ quán chưa nhập tài khoản nhận tiền nên chưa có mã QR.'}</span>
              {isOwner && <Link className="btn secondary small" href="/settings">Nhập tài khoản</Link>}
            </div>
          )}
          {bank.error && <div className="error-box">{bank.error}</div>}
          {s.transfers.length > 0 && (
            <div className="pay-match">
              <b>Vừa nhận đúng số tiền này</b>
              {s.transfers.map((t) => (
                <div className="set-row" key={t.id}>
                  <div><b>{money(t.amount)}</b><small>{dateTimeVi(t.transferred_at)} · {t.content || 'Không có nội dung'}</small></div>
                  <button type="button" className="btn secondary small" disabled={busy} onClick={() => markPaid({ method: 'bank', transferId: t.id })}>Của đơn này</button>
                </div>
              ))}
            </div>
          )}
          <div className="pay-actions">
            <button type="button" className="btn secondary big" disabled={busy} onClick={() => markPaid({ method: 'bank' })}><Icon name="bank" size={17} />Đã nhận CK</button>
            <button type="button" className="btn primary big" disabled={busy} onClick={() => markPaid({ method: 'cash' })}>Đã thu tiền mặt</button>
          </div>
        </div>
      )
    )}</Modal>
  );
}
