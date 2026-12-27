const CatalogContext = require('./CatalogContext');
const BranchCheck = require('../../models/center/BranchCheck');
const Checklist = require('../../models/center/Checklist');
const Stores = require('../../models/center/Store');
const Input = require('../../requests/center/OperationsRequest');
const Media = require('../../utils/centerMedia');
const transaction = require('../../utils/centerTransaction');

const { success } = require('../../utils/response');
const BusinessError = require('../../utils/BusinessError');
function entities(tables) {
    const items = new Set(),
        groups = new Set();
    for (const t of tables)
        for (const c of t.categories)
            for (const g of c.groups) {
                groups.add(g.id);
                for (const i of g.items) items.add(i.id);
            }
    return { items, groups };
}
function validate(tree, entries) {
    const allowed = entities(tree);
    for (const e of entries)
        if (!allowed[e.kind === 'group' ? 'groups' : 'items'].has(e.id))
            throw new BusinessError('Checklist tidak tersedia untuk toko ini. Muat ulang halaman.');
}

const BranchCheckController = {
    async index(req, res, next) {
        return CatalogContext.read(async ({ req, db, stores, store }) => {
            const date = Input.day(req.query.check_date || undefined),
                tables = await Checklist.tree(store, false),
                branch = store ? await BranchCheck.find(store, date) : null,
                results = branch ? await BranchCheck.results(branch.id) : [],
                photos = branch ? await BranchCheck.photos(branch.id) : [],
                name = stores.find((s) => Number(s.store_id) === store)?.name || '',
                folder = Media.branchFolder(name, date),
                summary = {
                    total: 0,
                    ok: 0,
                    not_ok: 0,
                    checked: 0,
                    percent: 0,
                    label: 'Belum Lengkap',
                };
            const photo = (row) => ({
                id: Number(row.id),
                url: Media.url(folder, row.img),
            });
            for (const table of tables)
                for (const category of table.categories)
                    for (const group of category.groups) {
                        const g = results.find((r) => Number(r.checklist_group_id) === group.id);
                        Object.assign(group, {
                            status: g?.status ?? null,
                            notes: g?.notes ?? '',
                            photos: photos
                                .filter((p) => Number(p.checklist_group_id) === group.id)
                                .map(photo),
                        });
                        for (const item of group.items) {
                            const r = results.find((r) => Number(r.checklist_item_id) === item.id);
                            Object.assign(item, {
                                status: r?.status ?? null,
                                notes: r?.notes ?? '',
                                photos: photos
                                    .filter((p) => Number(p.checklist_item_id) === item.id)
                                    .map(photo),
                            });
                        }
                        for (const r of group.items.length ? group.items : [group]) {
                            summary.total++;
                            if (r.status === 'ok') summary.ok++;
                            if (r.status === 'not_ok') summary.not_ok++;
                        }
                    }
            summary.checked = summary.ok + summary.not_ok;
            summary.percent = summary.total
                ? Math.round((summary.checked / summary.total) * 100)
                : 0;
            if (summary.not_ok) summary.label = 'Perlu Perhatian';
            else if (summary.total && summary.checked === summary.total) summary.label = 'Baik';
            return {
                stores,
                current_store_id: store,
                check_date: date,
                tables,
                branch_check: branch,
                summary,
                photos: photos
                    .filter((p) => p.checklist_item_id == null && p.checklist_group_id == null)
                    .map(photo),
                history: store ? await BranchCheck.history(store) : [],
                history_count: store ? await BranchCheck.count(store) : 0,
            };
        })(req, res, next);
    },
    async save(req, res) {
        const store = Input.id(req.centerStore),
            date = Input.day(req.body.check_date),
            entries = Input.entries(req.body),
            note = Input.text(req.body.summary_note);
        const id = await transaction(async (db) => {
            await Stores.authorize(store, req.administrator.administrator_id, true);
            validate(await Checklist.tree(store, false), entries);
            return BranchCheck.save(store, date, req.administrator.administrator_id, note, entries);
        });
        return success(res, { branch_check_id: id });
    },
    async uploadPhoto(req, res) {
        const store = Input.id(req.centerStore),
            check = Input.id(req.body.branch_check_id),
            kind = req.body.kind ?? null,
            id = Input.id(req.body.id || 0, 'Checklist tidak valid.', 0);
        let filename = null,
            folder = null,
            committed = false;
        try {
            const data = await transaction(async (db) => {
                await Stores.authorize(store, req.administrator.administrator_id, true);
                const row = await BranchCheck.owned(store, check, true);
                if (kind === 'item' || kind === 'group')
                    validate(await Checklist.tree(store, false), [{ id, kind }]);
                else if (kind != null && kind !== '')
                    throw new BusinessError('Jenis foto tidak valid.');
                folder = Media.branchFolder(row.store_name, String(row.check_date).slice(0, 10));
                filename = await Media.image(req.file, folder);
                return {
                    id: await BranchCheck.addPhoto(
                        check,
                        kind === 'item' ? id : null,
                        kind === 'group' ? id : null,
                        filename
                    ),
                    url: Media.url(folder, filename),
                    kind: kind || null,
                    entity_id: id || null,
                };
            });
            committed = true;
            return success(res, data);
        } finally {
            if (!committed && filename) await Media.remove(folder, filename);
        }
    },
    async deletePhoto(req, res) {
        const store = Input.id(req.centerStore),
            id = Input.id(req.params.id),
            row = await transaction(async (db) => {
                await Stores.authorize(store, req.administrator.administrator_id, true);
                const row = await BranchCheck.photo(store, id);
                await BranchCheck.deletePhoto(id);
                return row;
            });
        await Media.remove(
            Media.branchFolder(row.store_name, String(row.check_date).slice(0, 10)),
            row.img
        );
        return success(res);
    },
};

module.exports = BranchCheckController;
