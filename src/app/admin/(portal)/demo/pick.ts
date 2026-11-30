export type DemoOrg = { id: string; business_type: string; is_demo: boolean; demo_seeded_at: string | null };

/** The demo of this type that finished seeding (#188). A demo whose seed failed partway doesn't count. */
export function pickDemo<T extends DemoOrg>(owned: readonly T[], type: string): T | undefined {
  return owned.find((o) => o.is_demo && o.business_type === type && o.demo_seeded_at !== null);
}
