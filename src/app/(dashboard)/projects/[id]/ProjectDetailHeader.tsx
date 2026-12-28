'use client'
import { useState } from 'react'
import { Share2 } from 'lucide-react'
import { ProjectDialog } from '@/components/projects/ProjectDialog'
import { ProjectStatusActions } from '@/components/projects/ProjectStatusActions'
import type { Client, Project } from '@/types'

interface Props { project: Project; clients: Client[] }

export function ProjectDetailHeader({ project, clients }: Props) {
  const [showEdit, setShowEdit] = useState(false)
  return (
    <>
      <div className="flex flex-wrap items-center gap-2 shrink-0">
        {/* The link panel is last on a long page; go to it rather than sending straight away, so he sees what the client will get. */}
        {!project.is_personal && (
          <a href="#client-link"
            className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-3 py-2.5 sm:py-1.5 text-sm bg-[#715a3e] text-white rounded-lg hover:bg-[#8b7355] transition-colors">
            <Share2 size={14} /> Share with client
          </a>
        )}
        <ProjectStatusActions projectId={project.id} status={project.status} />
        <button onClick={() => setShowEdit(true)}
          className="px-3 py-1.5 text-sm border border-gray-300 rounded-lg hover:bg-gray-50 transition-colors shrink-0">
          Edit
        </button>
      </div>
      {showEdit && <ProjectDialog project={project} clients={clients} onClose={() => setShowEdit(false)} />}
    </>
  )
}
