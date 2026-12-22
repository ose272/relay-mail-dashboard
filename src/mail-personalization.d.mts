export type PersonalizationField = 'name' | 'store' | 'email';
export function personalizationFields(text?: string): PersonalizationField[];
export function personalizeMail(text: string | undefined, contact: Partial<Record<PersonalizationField, string>>): string;

