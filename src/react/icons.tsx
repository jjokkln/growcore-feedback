/** Die wenigen Zeichen des Werkzeugs, inline statt einer Icon-Bibliothek. */
type P = { size?: number };
const basis = (size = 16) => ({
  width: size,
  height: size,
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 2,
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
  "aria-hidden": true,
});

export const Funken = ({ size }: P) => (
  <svg {...basis(size)}>
    <path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z" />
    <path d="M19 15l.9 2.1L22 18l-2.1.9L19 21l-.9-2.1L16 18l2.1-.9z" />
  </svg>
);
export const Pfeil = ({ size }: P) => (
  <svg {...basis(size)}>
    <path d="M12 19V5M5 12l7-7 7 7" />
  </svg>
);
export const Kreuz = ({ size }: P) => (
  <svg {...basis(size)}>
    <path d="M18 6L6 18M6 6l12 12" />
  </svg>
);
export const Fadenkreuz = ({ size }: P) => (
  <svg {...basis(size)}>
    <circle cx="12" cy="12" r="8" />
    <path d="M12 2v4M12 18v4M2 12h4M18 12h4" />
  </svg>
);
export const Info = ({ size }: P) => (
  <svg {...basis(size)}>
    <circle cx="12" cy="12" r="9" />
    <path d="M12 11v5M12 8h.01" />
  </svg>
);
export const Start = ({ size }: P) => (
  <svg {...basis(size)}>
    <path d="M7 5l12 7-12 7z" />
  </svg>
);
export const Stift = ({ size }: P) => (
  <svg {...basis(size)}>
    <path d="M12 20h9" />
    <path d="M16.5 3.5a2.1 2.1 0 013 3L7 19l-4 1 1-4z" />
  </svg>
);
/** Einklappen: Die Spitze zeigt, wohin das Fenster geht. */
export const Runter = ({ size }: P) => (
  <svg {...basis(size)}>
    <path d="M6 9l6 6 6-6" />
  </svg>
);
export const Hoch = ({ size }: P) => (
  <svg {...basis(size)}>
    <path d="M18 15l-6-6-6 6" />
  </svg>
);
/** Der Einstieg in der Navigation — dasselbe Zeichen wie in Aghasadeh-Garage. */
export const Frage = ({ size }: P) => (
  <svg {...basis(size)}>
    <circle cx="12" cy="12" r="10" />
    <path d="M9.1 9a3 3 0 015.8 1c0 2-3 3-3 3M12 17h.01" />
  </svg>
);
export const Haken = ({ size }: P) => (
  <svg {...basis(size)} strokeWidth={3}>
    <path d="M20 6L9 17l-5-5" />
  </svg>
);
/** Griff zum Verschieben: sechs Punkte, wie überall. */
export const Griff = ({ size }: P) => (
  <svg {...basis(size)} fill="currentColor" stroke="none">
    <circle cx="9" cy="6" r="1.6" />
    <circle cx="15" cy="6" r="1.6" />
    <circle cx="9" cy="12" r="1.6" />
    <circle cx="15" cy="12" r="1.6" />
    <circle cx="9" cy="18" r="1.6" />
    <circle cx="15" cy="18" r="1.6" />
  </svg>
);

/** Daumen (0.17.0): `runter` dreht ihn um. Lucide-Form „thumbs-up“, inline wie die übrigen. */
export const Daumen = ({ size, runter }: P & { runter?: boolean }) => (
  <svg {...basis(size)} style={runter ? { transform: "scaleY(-1)" } : undefined}>
    <path d="M7 10v12" />
    <path d="M15 5.88 14 10h5.83a2 2 0 0 1 1.92 2.56l-2.33 8A2 2 0 0 1 17.5 22H4a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2h2.76a2 2 0 0 0 1.79-1.11L12 2a3.13 3.13 0 0 1 3 3.88Z" />
  </svg>
);

// Handy-Leiste (0.23.0): dort steht das Zeichen über dem Wort.
export const Auge = ({ size }: P) => (
  <svg {...basis(size)}>
    <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7z" />
    <circle cx="12" cy="12" r="3" />
  </svg>
);
export const TextStift = ({ size }: P) => (
  <svg {...basis(size)}>
    <path d="M4 7V5h12v2M10 5v13M7 18h5" />
    <path d="M15 19l1-3 4.5-4.5 2 2L18 18z" />
  </svg>
);
export const Blase = ({ size }: P) => (
  <svg {...basis(size)}>
    <path d="M21 11.5a8.4 8.4 0 0 1-12 7.6L3 21l1.9-6A8.4 8.4 0 1 1 21 11.5z" />
  </svg>
);
export const Kringel = ({ size }: P) => (
  <svg {...basis(size)}>
    <path d="M19 8.5C17.5 5.500 14.500 4 11 4 6 4 3 7.500 3 12s3.500 8 8.500 8S21 16.500 21 12c0-2.500-1-4.500-3.500-5.500" />
  </svg>
);
export const Mehr = ({ size }: P) => (
  <svg {...basis(size)}>
    <path d="M4 7h16M4 12h16M4 17h16" />
  </svg>
);
