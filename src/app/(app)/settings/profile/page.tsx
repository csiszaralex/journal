export const dynamic = 'force-dynamic';

import Link from 'next/link';
import { requirePageSession } from '@/lib/auth';
import { AiNotes } from '@/components/profile/AiNotes';
import { ProfileForm } from '@/components/profile/ProfileForm';
import { listNotesWithEvents } from '@/db/queries/ai-notes';
import { getBooleanSetting } from '@/db/queries/settings';
import { AI_NOTES_ENABLED } from '@/lib/ai-notes-config';
import { getProfileBio, listProfileFacts, listProfileQa } from '@/db/queries/profile';
import { getDict } from '@/i18n/request';

export default async function ProfilePage() {
  await requirePageSession();
  const d = await getDict();
  const bio = getProfileBio();
  const qaItems = listProfileQa();
  const facts = listProfileFacts();
  const notes = listNotesWithEvents();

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
      <AiNotes notes={notes.live} earlier={notes.earlier} enabled={getBooleanSetting(AI_NOTES_ENABLED)} />
    </div>
  );
}

