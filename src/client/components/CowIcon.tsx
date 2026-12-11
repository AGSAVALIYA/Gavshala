/** The cow from the logo, drawn in one colour for use on a tile. */
export function CowIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="-190 -170 380 340" className={className} fill="currentColor" aria-hidden>
      <path d="M-74-78c-34-10-56-38-52-78 16 30 40 44 74 46z" />
      <path d="M74-78c34-10 56-38 52-78-16 30-40 44-74 46z" />
      <path d="M-84-50c-40-16-74-6-92 22 34 18 70 14 96-8z" />
      <path d="M84-50c40-16 74-6 92 22-34 18-70 14-96-8z" />
      <path
        fillRule="evenodd"
        d="M-90-66c24-46 156-46 180 0 14 52-2 116-20 164-30 40-110 40-140 0-18-48-34-112-20-164zM-48-11a13 13 0 1 0 0 26 13 13 0 0 0 0-26zm96 0a13 13 0 1 0 0 26 13 13 0 0 0 0-26zM-28 82c-5.500 0-10 6.300-10 14s4.500 14 10 14 10-6.300 10-14-4.500-14-10-14zm56 0c-5.500 0-10 6.300-10 14s4.500 14 10 14 10-6.300 10-14-4.500-14-10-14z"
      />
    </svg>
  );
}
