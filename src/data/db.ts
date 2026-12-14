import Dexie, { type Table } from 'dexie';
import type {
  User,
  Role,
  UserRole,
  System,
  Unit,
  Rank,
  Performer,
  Template,
  TemplateTask,
  CompletedForm,
  CompletedTask,
  Signature,
  AuditEntry,
  Setting,
  Counter,
  UserSystemRank,
  TemplateBlock,
  CompletedBlock,
  Device,
  SyncState,
  SyncLogEntry,
  Exam,
  ExamQuestion,
  ExamAttempt,
  CertRenewal,
  RenewalApprover,
  TrackingFault,
  CertifierAuthorization,
  RankCertification,
  SystemRankPrerequisite,
  Certificate,
  CertificateTemplateRow,
  SubsystemInstance,
  InstalledItem,
  InspectionSchedule,
  TreatmentTask,
  RcaCase,
} from '@/types';
import { resolveSectionKey } from '@/services/sectionIdentity';

/**
 * Local, offline-first database (IndexedDB via Dexie).
 * Each device holds its own copy; completed forms carry a global UUID + device_id
 * so they can be merged into a master repository on connect (append-only sync).
 */
export class ChecklistDB extends Dexie {
  users!: Table<User, string>;
  roles!: Table<Role, string>;
  user_roles!: Table<UserRole, string>;
  systems!: Table<System, string>;
  units!: Table<Unit, string>;
  ranks!: Table<Rank, string>;
  performers!: Table<Performer, string>;
  templates!: Table<Template, string>;
  template_tasks!: Table<TemplateTask, string>;
  completed_forms!: Table<CompletedForm, string>;
  completed_tasks!: Table<CompletedTask, string>;
  signatures!: Table<Signature, string>;
  audit_log!: Table<AuditEntry, string>;
  settings!: Table<Setting, string>;
  counters!: Table<Counter, string>;
  user_system_ranks!: Table<UserSystemRank, string>;
  template_blocks!: Table<TemplateBlock, string>;
  completed_blocks!: Table<CompletedBlock, string>;
  devices!: Table<Device, string>;
  sync_state!: Table<SyncState, string>;
  sync_log!: Table<SyncLogEntry, string>;
  exams!: Table<Exam, string>;
  exam_questions!: Table<ExamQuestion, string>;
  exam_attempts!: Table<ExamAttempt, string>;
  cert_renewals!: Table<CertRenewal, string>;
  renewal_approvers!: Table<RenewalApprover, string>;
  tracking_faults!: Table<TrackingFault, string>;
  certifier_authorizations!: Table<CertifierAuthorization, string>;
  rank_certifications!: Table<RankCertification, string>;
  system_rank_prerequisites!: Table<SystemRankPrerequisite, string>;
  certificates!: Table<Certificate, string>;
  certificate_templates!: Table<CertificateTemplateRow, string>;
  subsystem_instances!: Table<SubsystemInstance, string>;
  installed_items!: Table<InstalledItem, string>;
  inspection_schedules!: Table<InspectionSchedule, string>;
  treatment_tasks!: Table<TreatmentTask, string>;
  rca_cases!: Table<RcaCase, string>;

  constructor(name = 'digital_checklist') {
    super(name);
    // Only indexed fields are listed; full objects are still stored.
    // Booleans (active) are not valid IndexedDB keys, so they are filtered in JS.
    this.version(1).stores({
      users: 'id, &username',
      roles: 'id, &name',
      user_roles: 'id, user_id, role_id, [user_id+role_id]',
      templates: 'id, name',
      template_tasks: 'id, template_id, sort_order',
      completed_forms:
        'id, device_id, template_id, performer_user_id, approver_user_id, status, date, created_at',
      completed_tasks: 'id, completed_form_id, result, sort_order',
      signatures: 'id, completed_form_id, signer_user_id, signer_type',
      audit_log: 'id, user_id, entity_type, entity_id, timestamp',
      settings: 'key',
    });

    // v2: multi-system support. Add the systems table and index templates by
    // system; backfill a default system for any pre-existing templates.
    this.version(2)
      .stores({
        systems: 'id, name',
        templates: 'id, name, system_id',
      })
      .upgrade(async (tx) => {
        const now = new Date().toISOString();
        const defaultId = crypto.randomUUID();
        const templates = await tx.table('templates').toArray();
        if (templates.length) {
          await tx.table('systems').put({
            id: defaultId,
            name: 'מערכת ראשית',
            active: true,
            created_at: now,
            updated_at: now,
          });
          await Promise.all(
            templates
              .filter((t: Template) => !t.system_id)
              .map((t: Template) => tx.table('templates').update(t.id, { system_id: defaultId }))
          );
        }
      });

    // v3: dynamic hierarchy — add units + ranks; templates gain rank_id + version.
    this.version(3)
      .stores({
        systems: 'id, name, sort_order',
        units: 'id, system_id, sort_order',
        ranks: 'id, sort_order',
        templates: 'id, name, system_id, rank_id',
      })
      .upgrade(async (tx) => {
        const now = new Date().toISOString();
        const rankId = crypto.randomUUID();
        await tx.table('ranks').put({
          id: rankId,
          name: 'דרג א׳',
          active: true,
          sort_order: 0,
          created_at: now,
          updated_at: now,
        });
        const templates = await tx.table('templates').toArray();
        await Promise.all(
          templates.map((t: Template) =>
            tx.table('templates').update(t.id, {
              rank_id: t.rank_id ?? rankId,
              version: t.version ?? 1,
            })
          )
        );
        // Give existing system types a stable display order.
        const systems = await tx.table('systems').toArray();
        await Promise.all(
          systems.map((s: System, i: number) =>
            tx.table('systems').update(s.id, { sort_order: s.sort_order ?? i })
          )
        );
      });

    // v4: every inspection now records two performers. Backfill an empty
    // second-performer name on existing forms (not indexed — data only).
    this.version(4)
      .stores({})
      .upgrade(async (tx) => {
        const forms = await tx.table('completed_forms').toArray();
        await Promise.all(
          forms
            .filter((f: CompletedForm) => f.performer2_name === undefined)
            .map((f: CompletedForm) => tx.table('completed_forms').update(f.id, { performer2_name: '' }))
        );
      });

    // v5: second performer is now a managed, selectable person. Add the
    // performers table and backfill performer2_id (null = not yet linked) on
    // existing forms. Historical name snapshots are preserved untouched.
    this.version(5)
      .stores({
        performers: 'id, sort_order',
      })
      .upgrade(async (tx) => {
        const forms = await tx.table('completed_forms').toArray();
        await Promise.all(
          forms
            .filter((f: CompletedForm) => f.performer2_id === undefined)
            .map((f: CompletedForm) => tx.table('completed_forms').update(f.id, { performer2_id: null }))
        );
      });

    // v6: automatic running בד״ח number. Add a per-unit serial counter table.
    // No backfill: existing forms keep their number as-is; new forms mint a
    // serial number on creation.
    this.version(6).stores({
      counters: 'id',
    });

    // v7: (a) equipment becomes a LIST of items; (b) forms gain a classification
    // (סיווג). Safe, non-destructive migration — no existing data is lost:
    //   • template tasks & completed-task snapshots keep their `equipment` text
    //     and gain an `equipment_items` list derived from it (split on commas /
    //     new lines). Both forms of the data are retained.
    //   • completed forms with no classification default to בלמ״ס (unclassified),
    //     the safe lowest level — never over-classifying a historical document.
    // No indexes change (these are data-only fields), so `stores({})` is enough.
    this.version(7)
      .stores({})
      .upgrade(async (tx) => {
        const splitItems = (text: unknown): string[] =>
          typeof text === 'string'
            ? text
                .split(/[\n,]+/)
                .map((s) => s.trim())
                .filter(Boolean)
            : [];

        const tmplTasks = await tx.table('template_tasks').toArray();
        await Promise.all(
          tmplTasks
            .filter((t: TemplateTask) => t.equipment_items === undefined)
            .map((t: TemplateTask) =>
              tx.table('template_tasks').update(t.id, { equipment_items: splitItems(t.equipment) })
            )
        );

        const compTasks = await tx.table('completed_tasks').toArray();
        await Promise.all(
          compTasks
            .filter((t: CompletedTask) => t.equipment_items_snapshot === undefined)
            .map((t: CompletedTask) =>
              tx
                .table('completed_tasks')
                .update(t.id, { equipment_items_snapshot: splitItems(t.equipment_snapshot) })
            )
        );

        const forms = await tx.table('completed_forms').toArray();
        await Promise.all(
          forms
            .filter((f: CompletedForm) => f.classification === undefined)
            .map((f: CompletedForm) =>
              tx.table('completed_forms').update(f.id, { classification: 'בלמ״ס' })
            )
        );
      });

    // v8: (a) classification now lives on the RANK (admin-set) and is inherited
    // by new forms; existing ranks get בלמ״ס as a safe default. (b) forms gain
    // an updated_at used for the drafts time-stamp — backfilled from created_at.
    // Data-only, so stores({}) is enough.
    this.version(8)
      .stores({})
      .upgrade(async (tx) => {
        const ranks = await tx.table('ranks').toArray();
        await Promise.all(
          ranks
            .filter((r: Rank) => r.classification === undefined)
            .map((r: Rank) => tx.table('ranks').update(r.id, { classification: 'בלמ״ס' }))
        );
        const forms = await tx.table('completed_forms').toArray();
        await Promise.all(
          forms
            .filter((f: CompletedForm) => f.updated_at === undefined)
            .map((f: CompletedForm) =>
              tx.table('completed_forms').update(f.id, { updated_at: f.created_at })
            )
        );
      });

    // v9: per-system/rank user certifications (הסמכות). A row means the user is
    // certified for that system up to `max_rank_id` (ranks are hierarchical).
    // Backfill is NON-DESTRUCTIVE and preserves existing access: every current
    // PERFORMER gets a certification at the TOP rank for every system, so no one
    // loses the ability to work until an admin narrows it down.
    this.version(9)
      .stores({
        user_system_ranks: 'id, user_id, system_id, [user_id+system_id]',
      })
      .upgrade(async (tx) => {
        const now = new Date().toISOString();
        const ranks = (await tx.table('ranks').toArray()).sort(
          (a: Rank, b: Rank) => a.sort_order - b.sort_order
        );
        const systems = await tx.table('systems').toArray();
        if (!ranks.length || !systems.length) return;
        const topRankId = ranks[ranks.length - 1].id;
        const roles = await tx.table('roles').toArray();
        const performerRoleId = roles.find((r: Role) => r.name === 'PERFORMER')?.id;
        if (!performerRoleId) return;
        const userRoles = await tx.table('user_roles').toArray();
        const performerIds = [
          ...new Set(
            userRoles
              .filter((ur: UserRole) => ur.role_id === performerRoleId)
              .map((ur: UserRole) => ur.user_id)
          ),
        ];
        const rows = [];
        for (const uid of performerIds) {
          for (const s of systems) {
            rows.push({
              id: crypto.randomUUID(),
              user_id: uid,
              system_id: s.id,
              max_rank_id: topRankId,
              created_at: now,
              updated_at: now,
            });
          }
        }
        if (rows.length) await tx.table('user_system_ranks').bulkAdd(rows);
      });

    // v10: Dynamic Checklist Builder. Templates become an ordered list of
    // BLOCKS. This is ADDITIVE — a 'check' block points to an existing
    // template_tasks row, so the entire inspection / fault / treatment pipeline
    // is untouched. The migration builds one check block per existing template
    // task (preserving order); template_tasks rows are kept as-is. Completed
    // blocks hold execution data for the NEW block types only.
    this.version(10)
      .stores({
        template_blocks: 'id, template_id, sort_order',
        completed_blocks: 'id, completed_form_id, sort_order',
      })
      .upgrade(async (tx) => {
        const now = new Date().toISOString();
        const tasks = await tx.table('template_tasks').toArray();
        const byTemplate = new Map<string, TemplateTask[]>();
        for (const t of tasks as TemplateTask[]) {
          const arr = byTemplate.get(t.template_id) ?? [];
          arr.push(t);
          byTemplate.set(t.template_id, arr);
        }
        const blocks: TemplateBlock[] = [];
        for (const [templateId, list] of byTemplate) {
          list
            .sort((a, b) => a.sort_order - b.sort_order)
            .forEach((t, i) => {
              blocks.push({
                id: crypto.randomUUID(),
                template_id: templateId,
                type: 'check',
                sort_order: i,
                config: { task_id: t.id },
                created_at: now,
                updated_at: now,
              });
            });
        }
        if (blocks.length) await tx.table('template_blocks').bulkAdd(blocks);
      });

    // v11: Draft/Publish for templates. Existing templates are treated as
    // already published (ever_published = true) so they keep working as-is;
    // only templates built in the new editor are drafts until first published.
    // Data-only fields, so stores({}) is enough.
    this.version(11)
      .stores({})
      .upgrade(async (tx) => {
        const templates = await tx.table('templates').toArray();
        await Promise.all(
          templates
            .filter((t: Template) => t.ever_published === undefined)
            .map((t: Template) =>
              tx.table('templates').update(t.id, {
                ever_published: true,
                has_unpublished_changes: false,
              })
            )
        );
      });

    // v12: Central station & two-way sync. Device registry, per-peer sync
    // watermarks, and a sync history. Additive only — no existing data touched,
    // so a device with no central keeps working exactly as before.
    this.version(12).stores({
      devices: 'id, code, status',
      sync_state: 'key',
      sync_log: 'id, at, direction, peer_device',
    });

    // v13: Certification exams. Additive — exams, their questions, and attempts.
    this.version(13).stores({
      exams: 'id, title, system_id, rank_id',
      exam_questions: 'id, exam_id, sort_order',
      exam_attempts: 'id, exam_id, user_id, device_id, status, started_at',
    });

    // v14: Certification renewal flow — renewal records + approver assignments.
    this.version(14).stores({
      cert_renewals: 'id, user_id, system_id, cert_id, attempt_id, status',
      renewal_approvers: 'id, user_id, system_id, rank_id',
    });
    // v15: Tracking faults (תקלה במעקב) — a separate tracking layer tied to the
    // unit (מספר מערכת). Indexed by unit + status so the "active for this unit"
    // lookup on every new בד״ח is fast and offline.
    this.version(15).stores({
      tracking_faults: 'id, unit_id, system_id, tracking_status, source_form_id',
    });

    // v16: (a) per-equipment-item calibration (ציוד הדורש כיול) on template tasks
    // and their completed snapshots; (b) approver-set fault severity (חומרת
    // אי־תקינות) on completed tasks. All fields are OPTIONAL and data-only (no new
    // indexes), so this is fully additive and backward-compatible: existing forms
    // and templates keep working unchanged (absent = no calibration / not graded).
    this.version(16).stores({});

    // v17: Certification mechanism extension.
    //  (a) CERTIFIER role (מסמיך) — ensure the role row exists so it can be
    //      assigned. (b) certifier_authorizations — explicit per-(system, rank)
    //      permission to certify (holding the role alone never suffices).
    //  (c) protected user identity (id_type / id_number) is a data-only field
    //      (no index), added additively. Fully backward-compatible.
    this.version(17)
      .stores({
        certifier_authorizations: 'id, user_id, system_id, rank_id, [user_id+system_id]',
      })
      .upgrade(async (tx) => {
        const roles = await tx.table('roles').toArray();
        if (!roles.some((r: Role) => r.name === 'CERTIFIER')) {
          await tx.table('roles').add({ id: crypto.randomUUID(), name: 'CERTIFIER' });
        }
      });

    // v18: granular certification layer.
    //  (a) rank_certifications — per-(user, system, RANK) grant with its own
    //      validity window + certifier snapshot (initial/renewal). The legacy
    //      user_system_ranks row remains as a derived max-rank projection, so
    //      VERO gating / pickers / dashboard keep working unchanged.
    //  (b) system_rank_prerequisites — admin-configured, per-system prerequisite
    //      edges between existing ranks (acyclic; enforced in the service).
    // Both are additive new tables; no existing data is touched or migrated.
    this.version(18).stores({
      rank_certifications:
        'id, user_id, system_id, rank_id, certifier_user_id, [user_id+system_id], [user_id+system_id+rank_id]',
      system_rank_prerequisites:
        'id, system_id, rank_id, prerequisite_rank_id, [system_id+rank_id]',
    });

    // v19: issued certificates (תעודות הסמכה) — immutable snapshots. Each row
    // freezes the employee + certification + certifier + signature + the design
    // used, so a historical certificate never changes and reprint is exact.
    // The editable templates live in `settings` (JSON), not here.
    this.version(19).stores({
      certificates: 'id, number, user_id, system_id, rank_id, action_type, [user_id+system_id]',
    });

    // v20: versioned WYSIWYG certificate templates (A4 canvas documents). One
    // editable draft per type plus published versions (history). Issued
    // certificates snapshot the published design, so templates never alter the
    // past. Additive table; legacy token designs keep rendering.
    this.version(20).stores({
      certificate_templates: 'id, type, status, [type+status]',
    });

    // v21: Maintenance lifecycle layer — PHYSICAL subsystems, persistent
    // installed items, and inspection schedules. Fully ADDITIVE: three new tables
    // only, and the new fields on Template (kind) / CompletedBlock
    // (subsystem_instance_id) are optional & data-only. No existing row is
    // touched or migrated, so every current בד״ח, template and history keeps
    // working exactly as before (a deployment that never defines a subsystem sees
    // no change at all).
    this.version(21).stores({
      subsystem_instances:
        'id, device_id, system_id, unit_id, template_id, [system_id+unit_id], [unit_id+active]',
      installed_items:
        'id, device_id, subsystem_instance_id, requirement_block_id, status, [subsystem_instance_id+status], [subsystem_instance_id+requirement_block_id]',
      inspection_schedules: 'id, system_id, rank_id, [system_id+rank_id]',
    });

    // v22: QUALITY LAYER — stable section identity (Phase 0). Adds an indexed
    // `section_key` to completed_tasks so faults/measurements of "the same
    // section" can be grouped across בד״חים by a REAL id (never text). New forms
    // bake it in at creation (forms.ts). This migration BACKFILLS existing forms
    // from each form's OWN frozen template_snapshot: a check task takes the
    // template_block_id of the block snapshot sharing its sort_order — an exact,
    // in-form match, not a heuristic. Flat/legacy forms with no block snapshot
    // fall back to a per-template positional key, which is still stable across
    // that template's forms. Purely additive: no result, fault or history row is
    // altered; only the previously-empty section_key is populated.
    this.version(22)
      .stores({
        completed_tasks: 'id, completed_form_id, result, sort_order, section_key',
      })
      .upgrade(async (tx) => {
        const forms = await tx.table('completed_forms').toArray();
        const byId = new Map<string, CompletedForm>(forms.map((f: CompletedForm) => [f.id, f]));
        const tasks = await tx.table('completed_tasks').toArray();
        const updated = (tasks as CompletedTask[]).filter((t) => !t.section_key);
        for (const t of updated) {
          t.section_key = resolveSectionKey(byId.get(t.completed_form_id), t);
        }
        if (updated.length) await tx.table('completed_tasks').bulkPut(updated);
      });

    // v23: QUALITY LAYER — treatment tasks + RCA cases (Phase 3). Two additive
    // tables that sit ON TOP of the existing fault/treatment pipeline (which is
    // untouched): a managed work-order created from a fault, and a root-cause
    // investigation for significant faults. No existing row is migrated.
    this.version(23).stores({
      treatment_tasks:
        'id, device_id, status, source_form_id, source_task_id, section_key, subsystem_instance_id, system_id, unit_id, owner_id, target_date',
      rca_cases:
        'id, device_id, status, source_form_id, source_task_id, section_key, subsystem_instance_id, system_id, severity',
    });
  }
}

export const db = new ChecklistDB();

/**
 * Multi-tab safety. Opening a NEWER VERO build while an OLDER one is still open
 * in another tab triggers an IndexedDB version upgrade that the browser BLOCKS
 * until the old connection closes — with no error, so the new tab would hang
 * silently (a dead login button). These handlers prevent that:
 *   • versionchange: when another tab needs to upgrade, we release our handle.
 *   • blocked: if OUR upgrade is held up by an old tab, record it so the UI can
 *     tell the user to close the other VERO window.
 */
export let dbUpgradeBlocked = false;
try {
  db.on('versionchange', () => {
    try {
      db.close();
    } catch {
      /* ignore */
    }
  });
  db.on('blocked', () => {
    dbUpgradeBlocked = true;
    // eslint-disable-next-line no-console
    console.warn('IndexedDB upgrade blocked by another open VERO tab/window.');
  });
} catch {
  /* older environments may not expose these events */
}
