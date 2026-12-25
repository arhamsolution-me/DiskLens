export interface DisplayUserInput {
  email?: string | null;
  user_metadata?: Record<string, unknown> | null;
}

export interface DisplayUser {
  name: string;
  email: string;
  initials: string;
}

function cleanMetadataName(metadata: Record<string, unknown> | null | undefined): string {
  if (!metadata) return '';

  for (const key of ['full_name', 'name', 'display_name']) {
    const value = metadata[key];
    if (typeof value === 'string' && value.trim().length > 0) {
      return value.trim();
    }
  }

  return '';
}

/** Builds display-safe name and initials from a Supabase user. */
export function getDisplayUser(user: DisplayUserInput, fallbackName = 'DiskLens'): DisplayUser {
  const email = user.email?.trim() ?? '';
  const metadataName = cleanMetadataName(user.user_metadata);
  const fallbackFromEmail = email.includes('@') ? email.split('@')[0] ?? '' : '';
  const name = metadataName || formatEmailHandle(fallbackFromEmail) || fallbackName;

  const words = name
    .replace(/[._-]+/g, ' ')
    .split(/\s+/)
    .filter((word) => word.length > 0 && /[a-z0-9]/i.test(word));

  let initials = '';
  if (words.length >= 2) {
    initials = `${words[0]?.[0] ?? ''}${words[words.length - 1]?.[0] ?? ''}`;
  } else if (words[0]) {
    // Single words with internal capitals (DiskLens) read better as D + L.
    const capitals = words[0].match(/[A-Z]/g);
    initials =
      capitals && capitals.length >= 2
        ? `${capitals[0]}${capitals[capitals.length - 1]}`
        : words[0].slice(0, 2);
  }

  return {
    name,
    email,
    initials: (initials || 'DL').toUpperCase(),
  };
}

function formatEmailHandle(handle: string): string {
  if (!handle) return '';
  return handle
    .replace(/[._-]+/g, ' ')
    .split(' ')
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}
