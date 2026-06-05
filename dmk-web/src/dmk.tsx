/**
 * DMK provider for the browser (WebHID transport). One instance per app.
 * WebHID is Chromium-only (Chrome/Edge/Brave), needs localhost or HTTPS, and
 * discovery/connect must be triggered from a user gesture (a button click).
 */
import { createContext, useContext, useEffect, useMemo, type PropsWithChildren } from "react";
import {
  DeviceManagementKit,
  DeviceManagementKitBuilder,
} from "@ledgerhq/device-management-kit";
import { webHidTransportFactory } from "@ledgerhq/device-transport-kit-web-hid";

const DmkContext = createContext<DeviceManagementKit | null>(null);

export function DmkProvider({ children }: PropsWithChildren) {
  const dmk = useMemo(
    () => new DeviceManagementKitBuilder().addTransport(webHidTransportFactory).build(),
    [],
  );
  useEffect(() => () => dmk.close(), [dmk]);
  return <DmkContext.Provider value={dmk}>{children}</DmkContext.Provider>;
}

export function useDmk(): DeviceManagementKit {
  const dmk = useContext(DmkContext);
  if (!dmk) throw new Error("useDmk must be used within DmkProvider");
  return dmk;
}
