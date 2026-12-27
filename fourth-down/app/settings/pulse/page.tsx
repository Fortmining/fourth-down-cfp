import {redirect} from 'next/navigation';
// Keep prior bookmarks useful. Draft choices are never imported as push consent.
export default function Page(){redirect('/settings#portal-alerts');}
