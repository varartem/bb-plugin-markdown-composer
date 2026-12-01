import type { ReactNode, SVGProps } from "react";

/** Stroke icons in bb's 24px line style, drawn inline so they never miss. */
function Glyph({
  children,
  ...props
}: SVGProps<SVGSVGElement> & { children: ReactNode }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      {...props}
    >
      {children}
    </svg>
  );
}

type IconProps = SVGProps<SVGSVGElement>;

export const BoldIcon = (props: IconProps) => (
  <Glyph {...props}>
    <path d="M6 12h9a4 4 0 0 1 0 8H7a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1h7a4 4 0 0 1 0 8" />
  </Glyph>
);
export const ItalicIcon = (props: IconProps) => (
  <Glyph {...props}>
    <path d="M19 4h-9M14 20H5M15 4 9 20" />
  </Glyph>
);
export const StrikeIcon = (props: IconProps) => (
  <Glyph {...props}>
    <path d="M16 4H9a3 3 0 0 0-2.83 4M14 12a4 4 0 0 1 0 8H6M4 12h16" />
  </Glyph>
);
export const CodeIcon = (props: IconProps) => (
  <Glyph {...props}>
    <path d="m16 18 6-6-6-6M8 6l-6 6 6 6" />
  </Glyph>
);
export const LinkIcon = (props: IconProps) => (
  <Glyph {...props}>
    <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
    <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
  </Glyph>
);
export const UnlinkIcon = (props: IconProps) => (
  <Glyph {...props}>
    <path d="m18.84 12.25 1.72-1.71a5 5 0 0 0-7.07-7.07l-1.72 1.71M5.17 11.75l-1.71 1.71a5 5 0 0 0 7.07 7.07l1.71-1.71M8 2v3M2 8h3M16 19v3M19 16h3" />
  </Glyph>
);
export const ExternalIcon = (props: IconProps) => (
  <Glyph {...props}>
    <path d="M15 3h6v6M10 14 21 3M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
  </Glyph>
);
export const PencilIcon = (props: IconProps) => (
  <Glyph {...props}>
    <path d="M21.17 6.81a1 1 0 0 0-3.99-3.99L3.84 16.17a2 2 0 0 0-.5.83l-1.32 4.35a.5.5 0 0 0 .62.62l4.35-1.32a2 2 0 0 0 .83-.5z" />
  </Glyph>
);
export const CheckIcon = (props: IconProps) => (
  <Glyph {...props}>
    <path d="M20 6 9 17l-5-5" />
  </Glyph>
);
export const HeadingIcon = ({ level, ...props }: IconProps & { level: 1 | 2 | 3 }) => (
  <Glyph {...props}>
    <path d="M4 12h8M4 18V6M12 18V6" />
    {level === 1 ? <path d="m17 12 3-2v8" /> : null}
    {level === 2 ? <path d="M21 18h-4c0-4 4-3 4-6 0-1.5-2-2.5-4-1" /> : null}
    {level === 3 ? (
      <path d="M17.5 10.5c1.7-1 3.5 0 3.5 1.5a2 2 0 0 1-2 2M17 17.5c2 1.5 4 .3 4-1.5a2 2 0 0 0-2-2" />
    ) : null}
  </Glyph>
);
export const BulletListIcon = (props: IconProps) => (
  <Glyph {...props}>
    <path d="M3 6h.01M3 12h.01M3 18h.01M8 6h13M8 12h13M8 18h13" />
  </Glyph>
);
export const OrderedListIcon = (props: IconProps) => (
  <Glyph {...props}>
    <path d="M10 6h11M10 12h11M10 18h11M4 6h1v4M4 10h2M6 18H4c0-1 2-2 2-3s-1-1.5-2-1" />
  </Glyph>
);
export const TaskListIcon = (props: IconProps) => (
  <Glyph {...props}>
    <path d="m3 7 2 2 4-4M3 17l2 2 4-4M13 6h8M13 12h8M13 18h8" />
  </Glyph>
);
export const QuoteIcon = (props: IconProps) => (
  <Glyph {...props}>
    <path d="M17 6H3M21 12H8M21 18H8M3 12v6" />
  </Glyph>
);
export const CodeBlockIcon = (props: IconProps) => (
  <Glyph {...props}>
    <rect x="3" y="3" width="18" height="18" rx="2" />
    <path d="m10 9-3 3 3 3M14 15l3-3-3-3" />
  </Glyph>
);
export const RowAddIcon = (props: IconProps) => (
  <Glyph {...props}>
    <rect x="3" y="3" width="18" height="8" rx="1" />
    <path d="M12 15v6M9 18h6" />
  </Glyph>
);
export const RowRemoveIcon = (props: IconProps) => (
  <Glyph {...props}>
    <rect x="3" y="3" width="18" height="8" rx="1" />
    <path d="M9 18h6" />
  </Glyph>
);
export const ColumnAddIcon = (props: IconProps) => (
  <Glyph {...props}>
    <rect x="3" y="3" width="8" height="18" rx="1" />
    <path d="M15 12h6M18 9v6" />
  </Glyph>
);
export const ColumnRemoveIcon = (props: IconProps) => (
  <Glyph {...props}>
    <rect x="3" y="3" width="8" height="18" rx="1" />
    <path d="M15 12h6" />
  </Glyph>
);
export const TrashIcon = (props: IconProps) => (
  <Glyph {...props}>
    <path d="M3 6h18M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2" />
  </Glyph>
);
export const MarkdownIcon = (props: IconProps) => (
  <Glyph {...props}>
    <rect x="2" y="5" width="20" height="14" rx="2" />
    <path d="M6 15V9l3 3 3-3v6M17 9v6M15 13l2 2 2-2" />
  </Glyph>
);
