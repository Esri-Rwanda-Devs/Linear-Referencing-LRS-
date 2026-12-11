/** Permission codes shared by the API seed and the UI. */

export const PERMISSIONS = {
  overviewRead: "overview.read",
  rlrsRead: "rlrs.read",
  rlrsExport: "rlrs.export",
  rlrsPrint: "rlrs.print",
  editWrite: "edit.write",
  tmsRead: "tms.read",
  tmsNetwork: "tms.network.read",
  tmsStations: "tms.stations.read",
  tmsCapacity: "tms.capacity.read",
  tmsImport: "tms.import.write",
  tmsExport: "tms.export",
  pmsRead: "pms.read",
  pmsCondition: "pms.condition.read",
  pmsSummary: "pms.summary.read",
  pmsNeeds: "pms.needs.read",
  pmsHdm: "pms.hdm.read",
  pmsProgramme: "pms.programme.read",
  pmsPolicy: "pms.policy.read",
  pmsInventory: "pms.inventory.read",
  pmsExport: "pms.export",
  urmsRead: "urms.read",
  rrmsProjectsRead: "rrms.projects.read",
  rrmsProjectsWrite: "rrms.projects.write",
  rrmsScenariosWrite: "rrms.scenarios.write",
  rrmsParcelsRead: "rrms.parcels.read",
  rrmsParcelsStatus: "rrms.parcels.status",
  rrmsProofsUpload: "rrms.proofs.upload",
  rrmsProofsDownload: "rrms.proofs.download",
  rrmsProofsDelete: "rrms.proofs.delete",
  rrmsRatesRead: "rrms.rates.read",
  rrmsRatesWrite: "rrms.rates.write",
  rrmsReportsExport: "rrms.reports.export",
  rrmsProclamationsRead: "rrms.proclamations.read",
  rrmsProclamationsWrite: "rrms.proclamations.write",
  rrmsOwnersRead: "rrms.owners.read",
  usersManage: "rrms.users.manage",
};

export function allows(permissions, code) {
  if (!code) return false;
  return Boolean(permissions?.includes(code));
}
