import { useEffect, useRef, useState } from "react";
import { assetIcons } from "../../assets";
import { useAuth } from "../../features/auth/AuthContext";

export default function ProfileMenu() {
  const { user, logout } = useAuth();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const rootRef = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const onPointer = (event) => {
      if (!rootRef.current?.contains(event.target)) setOpen(false);
    };
    const onKey = (event) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const logOut = async () => {
    setOpen(false);
    setBusy(true);
    try {
      await logout();
    } finally {
      setBusy(false);
    }
  };

  const label = user?.full_name || user?.username || "Sign in";

  return (
    <div className="profile-menu-root" ref={rootRef}>
      <button
        type="button"
        className="profile-container"
        aria-expanded={open}
        aria-haspopup="dialog"
        onClick={() => setOpen((current) => !current)}
      >
        <span className="profile-icon">
          <assetIcons.RiAccountCircleFill className="profile-icon-icon" />
        </span>
        <span className="profile-details-name">{label}</span>
      </button>
      {open && (
        <div className="profile-menu" role="dialog" aria-label="Signed-in user">
          {user ? (
            <>
              <p className="profile-menu-name">{user.full_name || user.username}</p>
              <dl>
                <div>
                  <dt>Username</dt>
                  <dd>{user.username}</dd>
                </div>
                {user.email && (
                  <div>
                    <dt>Email</dt>
                    <dd>{user.email}</dd>
                  </div>
                )}
                <div>
                  <dt>Roles</dt>
                  <dd>{(user.roles || []).join(", ") || "None"}</dd>
                </div>
              </dl>
              <button type="button" className="profile-logout" onClick={logOut} disabled={busy}>
                Log out
              </button>
            </>
          ) : (
            <p className="profile-menu-name">Not signed in</p>
          )}
        </div>
      )}
    </div>
  );
}
