import React from 'react';

export default function UploadProgress({ upload }) {
  const { confirmed, total, rate, retrying, updatedAt } = upload;
  const remaining = Math.max(0, total - confirmed);
  const stale = Date.now() - updatedAt > 120000;
  const seconds = rate ? Math.ceil(remaining / rate) : null;
  const eta = seconds > 60 ? Math.ceil(seconds / 60) + ' min' : seconds + ' sec';
  const title = retrying ? 'Upload interrupted · retrying' : stale ? 'Waiting for agent update'
    : !remaining ? 'Finalizing results' : 'Uploading scan results';
  return (
    <section className="dl-upload" aria-label="Result upload">
      <div><strong role="status">{title}</strong>
        <b>{total ? Math.floor(confirmed * 100 / total) : 100}%</b>
      </div>
      <progress aria-label="Confirmed file records" max={total || 1} value={confirmed} />
      <div>
        <span>{confirmed.toLocaleString()} of {total.toLocaleString()} saved</span>
        <span>{remaining.toLocaleString()} remaining</span>
        {!retrying && !stale && remaining > 0 && rate > 0 &&
          <span>{rate.toLocaleString()} files/sec · ~{eta} left</span>}
      </div>
    </section>
  );
}
