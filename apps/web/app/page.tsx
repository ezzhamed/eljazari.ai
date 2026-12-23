import { redirect } from 'next/navigation'

/** The workspace is the app; it opens on the model. */
export default function HomePage() {
  redirect('/dashboard/viewer')
}
