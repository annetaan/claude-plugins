export const LABELS = {
  driving: [
    "006B75",
    "A drive of the drive-issues plugin runs this issue. It adds and removes this label.",
  ],
  ask: ["d93f0b", "A decision only you can make. The issues it blocks wait until you close it."],
  auto: [
    "0E8A16",
    "A drive of the drive-issues plugin may start this issue. Only a person adds this label.",
  ],
} as const satisfies Readonly<Record<string, readonly [string, string]>>;
