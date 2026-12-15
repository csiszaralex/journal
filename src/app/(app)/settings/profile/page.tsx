export const dynamic = 'force-dynamic';

import Link from 'next/link';
import { requirePageSession } from '@/lib/auth';
import { ProfileForm } from '@/components/profile/ProfileForm';
import { getProfileBio, listProfileFacts, listProfileQa } from '@/db/queries/profile';
import { getDict } from '@/i18n/request';

export default async function ProfilePage() {
  await requirePageSession();
  const d = await getDict();
  const bio = getProfileBio();
  const qaItems = listProfileQa();
  const facts = listProfileFacts();

  return (
    <div className='space-y-6'>
      <div className='space-y-1'>
        <h1 className='text-xl font-semibold tracking-tight'>{d.profile.title}</h1>
        <p className='text-sm text-muted-foreground'>{d.profile.intro}</p>
        <Link
          href='/settings/profile/history'
          className='inline-block text-xs text-muted-foreground transition-colors hover:text-foreground'
        >
          {d.profile.historyLink}
        </Link>
      </div>
      <ProfileForm initialBio={bio} initialQaItems={qaItems} initialFacts={facts} />
    </div>
  );
}

