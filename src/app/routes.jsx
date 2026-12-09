import { assetIcons } from "../assets";
import { FiGrid } from "react-icons/fi";
import { PERMISSIONS } from "../features/auth/permissions";

export const appPages = [
  { id: "overview", name: "Overview", icon: FiGrid, permission: PERMISSIONS.overviewRead },
  { id: "analyse", name: "RLRS", icon: assetIcons.TbRoad, permission: PERMISSIONS.rlrsRead },
  { id: "cost", name: "RRMS", icon: assetIcons.GiTakeMyMoney, permission: PERMISSIONS.rrmsProjectsRead },
  { id: "traffic", name: "TMS", icon: assetIcons.Car, permission: PERMISSIONS.tmsRead },
  { id: "pavement", name: "PMS", icon: assetIcons.GiRoad, permission: PERMISSIONS.pmsRead },
  { id: "unsealed", name: "URMS", icon: assetIcons.GiRoad, permission: PERMISSIONS.urmsRead },
  { id: "edit", name: "Edit", icon: assetIcons.MdOutlineEditRoad, permission: PERMISSIONS.editWrite },
];
