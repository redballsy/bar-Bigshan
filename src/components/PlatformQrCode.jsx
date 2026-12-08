const PLATFORM_URL = 'https://redballsy.github.io/bar-Bigshan/';
const PLATFORM_QR_SRC = `https://api.qrserver.com/v1/create-qr-code/?size=240x240&data=${encodeURIComponent(PLATFORM_URL)}`;

export default function PlatformQrCode() {
  return (
    <div
      style={{
        marginTop: '1.25rem',
        display: 'inline-flex',
        flexDirection: 'column',
        alignItems: 'flex-start',
        gap: '0.5rem',
        padding: '0.85rem 1rem',
        borderRadius: '12px',
        backgroundColor: 'rgba(255, 255, 255, 0.05)',
        border: '1px solid rgba(255, 255, 255, 0.12)',
      }}
    >
      <span style={{ fontSize: '0.9rem', fontWeight: 500 }}>
        Scan to open Bar Bigshan
      </span>
      <img
        src={PLATFORM_QR_SRC}
        alt="QR code to open Bar Bigshan"
        width={148}
        height={148}
        style={{
          borderRadius: '8px',
          backgroundColor: '#ffffff',
          padding: '6px',
        }}
      />
      <span style={{ fontSize: '0.78rem', opacity: 0.75 }}>
        {PLATFORM_URL}
      </span>
    </div>
  );
}