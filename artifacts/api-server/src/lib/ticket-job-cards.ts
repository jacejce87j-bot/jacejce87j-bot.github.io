export const departmentValues = [
  "technical_support",
  "software_support",
  "scheduling",
  "administrators",
  "sales",
  "accounts",
] as const;

export type Department = typeof departmentValues[number];
