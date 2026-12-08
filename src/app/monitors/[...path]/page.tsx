import { notFound } from 'next/navigation'
import { Dashboard } from '@/app/_components/dashboard/dashboard'
import { pageFromPath, selectionFromPath } from '@/lib/dashboard-pages'

/**
 * The dashboard, opened at a monitor (/monitors/<id>), the form for adding
 * one (/monitors/new) or for editing one (/monitors/<id>/edit): see
 * dashboard-pages.
 */
export default async function Page({ params }: PageProps<'/monitors/[...path]'>) {
  const { path } = await params
  const at = `/monitors/${path.join('/')}`
  if (!pageFromPath(at) && !selectionFromPath(at)) notFound()
  return <Dashboard />
}
