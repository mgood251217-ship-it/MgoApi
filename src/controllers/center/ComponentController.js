const CatalogContext = require('./CatalogContext');
const Input = CatalogContext.Input;
const Model = require('../../models/center/Variant');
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

const ComponentController = {
    async save(req, res, next) {
        return CatalogContext.write(
            ['production_components', 'product_variants', 'orders'],
            async ({ db, store, input }) => {
                const model = Model;
                const id = Input.id(input.component_id ?? 0, 'Komponen tidak valid.', 0),
                    name = Input.name(input.name, 150, true);
                if (id)
                    return {
                        component: await rename(model, store, id, name, db),
                    };
                await model.duplicate('production_components', store, { name });
                return { component: await model.component(store, name) };
            }
        )(req, res, next);
    },
    async rename(model, store, id, name, db) {
        await model.find('production_components', store, id, true);
        const existing = await model.componentByName(store, name);
        const target = existing || { id, name };
        if (Number(target.id) === id) {
            await model.update('production_components', id, { name });
            return { ...target, name };
        }
        await model.mergeComponent(store, id, target.id);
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
            0
        );
        await model.remove('production_components', store, id);
        return target;
    },
    async link(model, store, product, variant, name, id, onlyMissing = true, db) {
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
            product
        );
    },
};

module.exports = ComponentController;
