import { Outlet } from 'react-router-dom'
import { PermissionNav } from '../../auth/Access'
import { PERMISSIONS } from '../../auth/permissions'

/** A tab marked hidden is left out of the menu; its page and route stay in place. */
export const TABS: { to: string; label: string; end?: boolean; hidden?: boolean; permission?: string }[] = [
  { to: '/', label: 'Network map', end: true, permission: PERMISSIONS.tmsNetwork },
  { to: '/stations', label: 'Count stations', permission: PERMISSIONS.tmsStations },
  { to: '/import', label: 'Import and validation', permission: PERMISSIONS.tmsImport },
  { to: '/capacity', label: 'Capacity analysis', permission: PERMISSIONS.tmsCapacity },
  // { to: '/growth', label: 'Growth and loading' },
  { to: '/weighbridge', label: 'Weighbridge', hidden: true },
  { to: '/parameters', label: 'Outputs and parameters', hidden: true },
]

export function AppShell() {
  return (
    <>
      <PermissionNav tabs={TABS} className="tms-nav" label="Traffic sections" />
      <div className="tms-scroll">
        <Outlet />
      </div>
    </>
  )
}
