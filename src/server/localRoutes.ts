import express, { type NextFunction, type Request, type Response } from 'express';
import {
  archiveLocalWorkspace,
  bulkImportLocalProducts,
  changeOwnLocalPassword,
  clearLocalAudit,
  clearLocalWorkspaceMonth,
  createLocalProduct,
  createLocalUserByAdmin,
  createSafeSqliteSnapshotBytes,
  deleteLocalArchive,
  deleteLocalProduct,
  deleteLocalUserByAdmin,
  exportFullLocalBackup,
  getLocalBootstrap,
  getLocalPublicAppearance,
  getLocalUserByToken,
  hasAnyLocalPerm,
  hasLocalPerm,
  importWorkspaceBundle,
  isLocalInitialized,
  listLocalProducts,
  loginLocalUser,
  mergeLocalProducts,
  recordLocalAudit,
  registerLocalUser,
  resetAllLocalWorkspace,
  resolveLocalDbPath,
  revokeLocalSession,
  saveLocalConfig,
  saveLocalDismissedLegacyKeys,
  saveLocalLogo,
  saveLocalRaci,
  saveLocalRbac,
  saveLocalRemarks,
  saveLocalReportPrefs,
  setupFirstLocalAdmin,
  syncLocalReceipts,
  syncLocalStatements,
  syncLocalVending,
  updateLocalProduct,
  updateLocalUserByAdmin,
  type LocalAuthUser,
} from './localDb.ts';
import type {
  AppConfig,
  AuditCategory,
  AuditStatus,
  BankStatementResult,
  CatalogProductInput,
  PermissionId,
  RaciMatrix,
  RbacMatrix,
  ReceiptRecord,
  ReportVendingPrefs,
  RoleId,
  VendingWorkspaceData,
  WorkspaceRemarkItem,
} from '../types/app.ts';

interface LocalAuthedRequest extends Request {
  localUser?: LocalAuthUser;
  localToken?: string;
}

function extractBearerToken(req: Request): string {
  const header = req.headers.authorization || '';
  if (!header.startsWith('Bearer ')) return '';
  return header.slice('Bearer '.length).trim();
}

function requireLocalAuth(req: LocalAuthedRequest, res: Response, next: NextFunction): void {
  const token = extractBearerToken(req);
  if (!token) {
    res.status(401).json({ error: 'Not signed in.' });
    return;
  }
  const user = getLocalUserByToken(token);
  if (!user) {
    res.status(401).json({ error: 'Session expired or invalid. Please sign in again.' });
    return;
  }
  req.localUser = user;
  req.localToken = token;
  next();
}

function requirePerm(perm: PermissionId) {
  return (req: LocalAuthedRequest, res: Response, next: NextFunction): void => {
    const user = req.localUser;
    if (!user) {
      res.status(401).json({ error: 'Not signed in.' });
      return;
    }
    if (!hasLocalPerm(user, perm)) {
      res.status(403).json({ error: `Permission denied (${perm}).` });
      return;
    }
    next();
  };
}

function requireAnyPerm(perms: PermissionId[]) {
  return (req: LocalAuthedRequest, res: Response, next: NextFunction): void => {
    const user = req.localUser;
    if (!user) {
      res.status(401).json({ error: 'Not signed in.' });
      return;
    }
    if (!hasAnyLocalPerm(user, perms)) {
      res.status(403).json({ error: 'Permission denied.' });
      return;
    }
    next();
  };
}

function sendErr(res: Response, err: unknown, fallbackStatus = 400): void {
  const message = err instanceof Error ? err.message : 'Request failed.';
  const status = /not found/i.test(message)
    ? 404
    : /already|taken/i.test(message)
      ? 409
      : /permission|only super admin|disabled|invalid username or password|incorrect/i.test(message)
        ? 403
        : fallbackStatus;
  res.status(status).json({ error: message });
}

export function createLocalApiRouter() {
  const router = express.Router();

  router.get('/status', (_req: Request, res: Response) => {
    try {
      res.json({
        initialized: isLocalInitialized(),
        dbPath: resolveLocalDbPath(),
        aiConfigured: Boolean((process.env.GEMINI_API_KEY || '').trim()),
      });
    } catch (err) {
      sendErr(res, err, 500);
    }
  });

  router.get('/public', (_req: Request, res: Response) => {
    try {
      res.json(getLocalPublicAppearance());
    } catch (err) {
      sendErr(res, err, 500);
    }
  });

  router.post('/auth/setup', (req: Request, res: Response) => {
    try {
      const result = setupFirstLocalAdmin({
        username: String(req.body?.username || ''),
        name: String(req.body?.name || ''),
        password: String(req.body?.password || ''),
      });
      res.json(result);
    } catch (err) {
      sendErr(res, err, 400);
    }
  });

  router.post('/auth/login', (req: Request, res: Response) => {
    try {
      const result = loginLocalUser({
        username: String(req.body?.username || ''),
        password: String(req.body?.password || ''),
      });
      res.json(result);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Sign-in failed.';
      res.status(401).json({ error: msg });
    }
  });

  router.post('/auth/register', (req: Request, res: Response) => {
    try {
      const result = registerLocalUser({
        username: String(req.body?.username || ''),
        name: String(req.body?.name || ''),
        password: String(req.body?.password || ''),
      });
      res.json(result);
    } catch (err) {
      sendErr(res, err, 400);
    }
  });

  router.post('/auth/logout', (req: LocalAuthedRequest, res: Response) => {
    const token = extractBearerToken(req);
    if (token) revokeLocalSession(token);
    res.json({ ok: true });
  });

  router.post('/auth/change-password', requireLocalAuth, (req: LocalAuthedRequest, res: Response) => {
    try {
      const result = changeOwnLocalPassword(
        req.localUser!,
        String(req.body?.currentPassword || ''),
        String(req.body?.newPassword || ''),
      );
      res.json(result);
    } catch (err) {
      sendErr(res, err, 400);
    }
  });

  router.get('/bootstrap', requireLocalAuth, (req: LocalAuthedRequest, res: Response) => {
    try {
      res.json(getLocalBootstrap(req.localUser!));
    } catch (err) {
      sendErr(res, err, 500);
    }
  });

  // ===== Audit =====
  router.post('/audit', requireLocalAuth, (req: LocalAuthedRequest, res: Response) => {
    try {
      const category = String(req.body?.category || 'DATA') as AuditCategory;
      const validCats = new Set<AuditCategory>(['AUTH', 'RBAC', 'CONFIG', 'DATA', 'EXPORT', 'SECURITY']);
      const validStatuses = new Set<AuditStatus>(['SUCCESS', 'DENIED', 'WARNING']);
      const status = String(req.body?.status || 'SUCCESS') as AuditStatus;
      const auditEntry = recordLocalAudit(
        req.localUser!,
        validCats.has(category) ? category : 'DATA',
        String(req.body?.action || 'Event'),
        String(req.body?.detail || ''),
        validStatuses.has(status) ? status : 'SUCCESS',
      );
      res.json({ auditEntry });
    } catch (err) {
      sendErr(res, err, 400);
    }
  });

  router.delete(
    '/audit',
    requireLocalAuth,
    requirePerm('act.clearAudit'),
    (req: LocalAuthedRequest, res: Response) => {
      try {
        const auditEntry = clearLocalAudit(req.localUser!);
        res.json({ auditEntry });
      } catch (err) {
        sendErr(res, err, 500);
      }
    },
  );

  // ===== Settings & Governance =====
  router.put(
    '/config',
    requireLocalAuth,
    requirePerm('act.manageConfig'),
    (req: LocalAuthedRequest, res: Response) => {
      try {
        const out = saveLocalConfig(
          req.localUser!,
          (req.body?.config || {}) as AppConfig,
          String(req.body?.detail || ''),
        );
        res.json(out);
      } catch (err) {
        sendErr(res, err, 400);
      }
    },
  );

  router.put(
    '/logo',
    requireLocalAuth,
    requirePerm('act.manageConfig'),
    (req: LocalAuthedRequest, res: Response) => {
      try {
        const out = saveLocalLogo(req.localUser!, String(req.body?.dataUrl || ''));
        res.json(out);
      } catch (err) {
        sendErr(res, err, 400);
      }
    },
  );

  router.put(
    '/rbac',
    requireLocalAuth,
    requirePerm('act.manageRbac'),
    (req: LocalAuthedRequest, res: Response) => {
      try {
        const out = saveLocalRbac(
          req.localUser!,
          (req.body?.rbac || {}) as RbacMatrix,
          String(req.body?.detail || ''),
        );
        res.json(out);
      } catch (err) {
        sendErr(res, err, 400);
      }
    },
  );

  router.put(
    '/raci',
    requireLocalAuth,
    requirePerm('act.manageRbac'),
    (req: LocalAuthedRequest, res: Response) => {
      try {
        const out = saveLocalRaci(
          req.localUser!,
          (req.body?.raci || {}) as RaciMatrix,
          req.body?.rbac as RbacMatrix | undefined,
          typeof req.body?.detail === 'string' ? req.body.detail : undefined,
        );
        res.json(out);
      } catch (err) {
        sendErr(res, err, 400);
      }
    },
  );

  router.put(
    '/report-prefs',
    requireLocalAuth,
    requirePerm('act.edit'),
    (req: LocalAuthedRequest, res: Response) => {
      try {
        const out = saveLocalReportPrefs(
          req.localUser!,
          (req.body?.reportPrefs || {}) as ReportVendingPrefs,
          String(req.body?.detail || ''),
        );
        res.json(out);
      } catch (err) {
        sendErr(res, err, 400);
      }
    },
  );

  router.put(
    '/remarks',
    requireLocalAuth,
    requirePerm('act.edit'),
    (req: LocalAuthedRequest, res: Response) => {
      try {
        const out = saveLocalRemarks(
          req.localUser!,
          (Array.isArray(req.body?.items) ? req.body.items : []) as WorkspaceRemarkItem[],
          String(req.body?.detail || ''),
        );
        res.json(out);
      } catch (err) {
        sendErr(res, err, 400);
      }
    },
  );

  router.put(
    '/legacy-dismissed',
    requireLocalAuth,
    requirePerm('act.manageProducts'),
    (req: LocalAuthedRequest, res: Response) => {
      try {
        const keys = Array.isArray(req.body?.keys) ? (req.body.keys as string[]) : [];
        const out = saveLocalDismissedLegacyKeys(
          req.localUser!,
          keys,
          typeof req.body?.detail === 'string' ? req.body.detail : undefined,
        );
        res.json(out);
      } catch (err) {
        sendErr(res, err, 400);
      }
    },
  );

  // ===== Users =====
  router.post(
    '/users',
    requireLocalAuth,
    requirePerm('act.manageUsers'),
    (req: LocalAuthedRequest, res: Response) => {
      try {
        const out = createLocalUserByAdmin(req.localUser!, {
          username: String(req.body?.username || ''),
          name: String(req.body?.name || ''),
          role: String(req.body?.role || 'staff') as RoleId,
          password: String(req.body?.password || ''),
        });
        res.json(out);
      } catch (err) {
        sendErr(res, err, 400);
      }
    },
  );

  router.patch(
    '/users/:id',
    requireLocalAuth,
    requirePerm('act.manageUsers'),
    (req: LocalAuthedRequest, res: Response) => {
      try {
        const targetId = String(req.params.id || '').trim();
        const out = updateLocalUserByAdmin(req.localUser!, targetId, {
          role: req.body?.role as RoleId | undefined,
          active: typeof req.body?.active === 'boolean' ? req.body.active : undefined,
          password: typeof req.body?.password === 'string' ? req.body.password : undefined,
          name: typeof req.body?.name === 'string' ? req.body.name : undefined,
          action: typeof req.body?.action === 'string' ? req.body.action : undefined,
          detail: typeof req.body?.detail === 'string' ? req.body.detail : undefined,
          status: req.body?.status as AuditStatus | undefined,
        });
        res.json(out);
      } catch (err) {
        sendErr(res, err, 400);
      }
    },
  );

  router.delete(
    '/users/:id',
    requireLocalAuth,
    requirePerm('act.manageUsers'),
    (req: LocalAuthedRequest, res: Response) => {
      try {
        const targetId = String(req.params.id || '').trim();
        res.json(deleteLocalUserByAdmin(req.localUser!, targetId));
      } catch (err) {
        sendErr(res, err, 400);
      }
    },
  );

  // ===== Receipts / Statements / Vending Sync =====
  router.put(
    '/receipts/sync',
    requireLocalAuth,
    requirePerm('act.edit'),
    (req: LocalAuthedRequest, res: Response) => {
      try {
        const receipts = Array.isArray(req.body?.receipts)
          ? (req.body.receipts as ReceiptRecord[])
          : [];
        res.json(syncLocalReceipts(req.localUser!, receipts));
      } catch (err) {
        sendErr(res, err, 400);
      }
    },
  );

  router.put(
    '/statements/sync',
    requireLocalAuth,
    requirePerm('act.edit'),
    (req: LocalAuthedRequest, res: Response) => {
      try {
        const statements = Array.isArray(req.body?.statements)
          ? (req.body.statements as BankStatementResult[])
          : [];
        res.json(syncLocalStatements(req.localUser!, statements));
      } catch (err) {
        sendErr(res, err, 400);
      }
    },
  );

  router.put(
    '/vending/sync',
    requireLocalAuth,
    requirePerm('act.edit'),
    (req: LocalAuthedRequest, res: Response) => {
      try {
        const vending = (req.body?.vending || {}) as VendingWorkspaceData;
        res.json(syncLocalVending(req.localUser!, vending));
      } catch (err) {
        sendErr(res, err, 400);
      }
    },
  );

  // ===== Master Product Catalog =====
  router.get(
    '/products',
    requireLocalAuth,
    requireAnyPerm(['tab.products', 'tab.receipts', 'tab.vending', 'tab.stock', 'tab.reports']),
    (_req: LocalAuthedRequest, res: Response) => {
      try {
        res.json({ products: listLocalProducts() });
      } catch (err) {
        sendErr(res, err, 500);
      }
    },
  );

  router.post(
    '/products',
    requireLocalAuth,
    requirePerm('act.manageProducts'),
    (req: LocalAuthedRequest, res: Response) => {
      try {
        res.json(createLocalProduct(req.localUser!, (req.body?.input || {}) as CatalogProductInput));
      } catch (err) {
        sendErr(res, err, 400);
      }
    },
  );

  router.post(
    '/products/bulk',
    requireLocalAuth,
    requirePerm('act.manageProducts'),
    (req: LocalAuthedRequest, res: Response) => {
      try {
        const items = Array.isArray(req.body?.items) ? (req.body.items as CatalogProductInput[]) : [];
        res.json(bulkImportLocalProducts(req.localUser!, items));
      } catch (err) {
        sendErr(res, err, 400);
      }
    },
  );

  router.post(
    '/products/merge',
    requireLocalAuth,
    requirePerm('act.manageProducts'),
    (req: LocalAuthedRequest, res: Response) => {
      try {
        const targetId = Math.trunc(Number(req.body?.targetId));
        const sourceIds = Array.isArray(req.body?.sourceIds)
          ? (req.body.sourceIds as unknown[]).map((x) => Math.trunc(Number(x))).filter(Number.isFinite)
          : [];
        res.json(mergeLocalProducts(req.localUser!, targetId, sourceIds));
      } catch (err) {
        sendErr(res, err, 400);
      }
    },
  );

  router.patch(
    '/products/:id',
    requireLocalAuth,
    requirePerm('act.manageProducts'),
    (req: LocalAuthedRequest, res: Response) => {
      try {
        const id = Math.trunc(Number(req.params.id));
        if (!Number.isFinite(id) || id < 1) throw new Error('Invalid product ID.');
        res.json(updateLocalProduct(req.localUser!, id, (req.body?.input || {}) as CatalogProductInput));
      } catch (err) {
        sendErr(res, err, 400);
      }
    },
  );

  router.delete(
    '/products/:id',
    requireLocalAuth,
    requirePerm('act.manageProducts'),
    (req: LocalAuthedRequest, res: Response) => {
      try {
        const id = Math.trunc(Number(req.params.id));
        if (!Number.isFinite(id) || id < 1) throw new Error('Invalid product ID.');
        const label = String(req.body?.label || req.query?.label || `#${id}`);
        res.json(deleteLocalProduct(req.localUser!, id, label));
      } catch (err) {
        sendErr(res, err, 400);
      }
    },
  );

  // ===== Archives & Workspace Reset =====
  router.post(
    '/workspace/archive',
    requireLocalAuth,
    requirePerm('act.edit'),
    (req: LocalAuthedRequest, res: Response) => {
      try {
        const resetActive = Boolean(req.body?.resetActive);
        if (resetActive && !hasAnyLocalPerm(req.localUser!, ['act.delete', 'act.resetWorkspace'])) {
          res.status(403).json({ error: 'Delete or workspace reset permission required to clear active records.' });
          return;
        }
        const out = archiveLocalWorkspace(
          req.localUser!,
          String(req.body?.label || ''),
          resetActive,
          req.body?.carryForwardStock !== false,
        );
        res.json(out);
      } catch (err) {
        sendErr(res, err, 400);
      }
    },
  );

  router.delete(
    '/archives/:id',
    requireLocalAuth,
    requireAnyPerm(['act.delete', 'act.resetWorkspace']),
    (req: LocalAuthedRequest, res: Response) => {
      try {
        const id = Math.trunc(Number(req.params.id));
        if (!Number.isFinite(id) || id < 1) throw new Error('Invalid archive ID.');
        res.json(deleteLocalArchive(req.localUser!, id));
      } catch (err) {
        sendErr(res, err, 400);
      }
    },
  );

  router.post(
    '/workspace/reset',
    requireLocalAuth,
    requirePerm('act.resetWorkspace'),
    (req: LocalAuthedRequest, res: Response) => {
      try {
        res.json(resetAllLocalWorkspace(req.localUser!, Boolean(req.body?.includeArchives)));
      } catch (err) {
        sendErr(res, err, 400);
      }
    },
  );

  router.post(
    '/workspace/clear-month',
    requireLocalAuth,
    requirePerm('act.resetWorkspace'),
    (req: LocalAuthedRequest, res: Response) => {
      try {
        const month = String(req.body?.month || '').trim();
        if (!/^\d{4}-\d{2}$/.test(month)) throw new Error('Invalid month format (expected YYYY-MM).');
        res.json(
          clearLocalWorkspaceMonth(req.localUser!, {
            month,
            clearReceipts: req.body?.clearReceipts !== false,
            clearStatements: req.body?.clearStatements !== false,
            clearSales: req.body?.clearSales !== false,
          }),
        );
      } catch (err) {
        sendErr(res, err, 400);
      }
    },
  );

  router.get(
    '/backup/export',
    requireLocalAuth,
    requirePerm('tab.backup'),
    (_req: LocalAuthedRequest, res: Response) => {
      try {
        res.json(exportFullLocalBackup());
      } catch (err) {
        sendErr(res, err, 500);
      }
    },
  );

  router.get(
    '/backup/sqlite',
    requireLocalAuth,
    requirePerm('tab.backup'),
    (_req: LocalAuthedRequest, res: Response) => {
      try {
        const snap = createSafeSqliteSnapshotBytes();
        res.setHeader('Content-Type', 'application/vnd.sqlite3');
        res.setHeader('Content-Disposition', `attachment; filename="${snap.filename}"`);
        res.send(snap.buffer);
      } catch (err) {
        sendErr(res, err, 500);
      }
    },
  );

  router.post(
    '/backup/import',
    requireLocalAuth,
    requirePerm('tab.backup'),
    requirePerm('act.edit'),
    (req: LocalAuthedRequest, res: Response) => {
      try {
        const mode = req.body?.mode === 'replace' ? 'replace' : 'merge';
        if (
          mode === 'replace' &&
          !hasAnyLocalPerm(req.localUser!, ['act.manageConfig', 'act.resetWorkspace'])
        ) {
          res.status(403).json({
            error: 'Manage Config or Workspace Reset permission is required for Replace mode.',
          });
          return;
        }
        const out = importWorkspaceBundle(req.localUser!, req.body?.bundle, {
          mode,
          includeSettings: req.body?.includeSettings !== false,
          sourceLabel: 'transfer package',
        });
        res.json(out);
      } catch (err) {
        sendErr(res, err, 400);
      }
    },
  );

  router.post(
    '/sync/pull',
    requireLocalAuth,
    requirePerm('tab.backup'),
    requirePerm('act.edit'),
    (req: LocalAuthedRequest, res: Response) => {
      try {
        const mode = req.body?.mode === 'replace' ? 'replace' : 'merge';
        if (
          mode === 'replace' &&
          !hasAnyLocalPerm(req.localUser!, ['act.manageConfig', 'act.resetWorkspace'])
        ) {
          res.status(403).json({
            error: 'Manage Config or Workspace Reset permission is required for Replace mode.',
          });
          return;
        }
        const out = importWorkspaceBundle(req.localUser!, req.body?.bundle, {
          mode,
          includeSettings: req.body?.includeSettings !== false,
          sourceLabel: 'Cloud Firestore sync',
        });
        res.json(out);
      } catch (err) {
        sendErr(res, err, 400);
      }
    },
  );

  return router;
}

