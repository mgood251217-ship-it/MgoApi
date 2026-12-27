const { write, Input } = require('./CatalogContext');
const Model = require('../../models/center/Variant');
const BusinessError = require('../../utils/BusinessError');
function walk(data, replace, context = {}) {
    if (!data || typeof data !== 'object') return;
    const variant = {
        ...context,
        ...data,
        id: data.id ?? context.product_variant_id ?? 0,
        options: data.legacy_options ?? data.options ?? context.options ?? [],
    };
    if (Array.isArray(data.components)) for (const c of data.components) replace(c, variant);
    for (const [key, value] of Object.entries(data))
        if (key !== 'components') walk(value, replace, variant);
}
async function rename(model, store, id, name, db, schema) {
    await model.find('production_components', store, id, true, db);
    const existing = await model.componentByName(store, name, db);
    const target = existing || { id, name };
    if (Number(target.id) === id) {
        await model.update('production_components', id, { name }, db, schema);
        return { ...target, name };
    }
    await model.mergeComponent(store, id, target.id, db);
    await model.rewriteSnapshots(
        store,
        (data, row) =>
            walk(
                data,
                (c) => {
                    if (Number(c.component_id) === id) c.component_id = Number(target.id);
                },
                row
            ),
        0,
        db,
        schema
    );
    await model.remove('production_components', store, id, db);
    return target;
}
async function link(model, store, product, variant, name, id, onlyMissing = true, db) {
    const options = JSON.stringify(variant._legacy_options ?? variant.options);
    await model.rewriteSnapshots(
        store,
        (data, row) =>
            walk(
                data,
                (component, snapshot) => {
                    if (
                        Number(snapshot.id) === Number(variant.id) &&
                        JSON.stringify(snapshot.options) === options &&
                        component.name === name &&
                        (!onlyMissing || !component.component_id)
                    )
                        component.component_id = id;
                },
                row
            ),
        product,
        db,
        Model.schemaFor(db)
    );
}
const save = write(
    ['production_components', 'product_variants', 'orders'],
    async ({ db, schema, store, input }) => {
        const model = Model;
        if (
            !(await schema.has('production_components')) ||
            !(await schema.has('product_variant_components', 'component_id'))
        )
            throw new BusinessError('Master nama meteran belum tersedia.');
        const id = Input.id(input.component_id ?? 0, 'Komponen tidak valid.', 0),
            name = Input.name(input.name, 150, true);
        if (id) return { component: await rename(model, store, id, name, db, schema) };
        await model.duplicate('production_components', store, { name }, 0, db, schema);
        return { component: await model.component(store, name, db, schema) };
    }
);
module.exports = { save, rename, link };
