import { Coffee, Plus } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../api/client';
import { Check, Empty, formValues, ImageUpload, Input, Load, Modal, Select, Textarea, useAction, useApi } from '../../components/ui';
import { Page } from '../../layouts/Shell';
import { inr, toPaise, when } from '../../utils/format';
import type { Category, Product } from '../pos/Pos';

export function Products() {
  const products = useApi<{ products: Product[] }>(['products'], '/cafe/products');
  const categories = useApi<{ categories: Category[] }>(['categories'], '/cafe/categories');
  const [editing, setEditing] = useState<Product | 'new' | null>(null);
  const [stockFor, setStockFor] = useState<Product | null>(null);
  const [search, setSearch] = useState('');
  const toggle = useAction((p: Product) => api(`/cafe/products/${p._id}`, { method: 'PATCH', body: { available: !p.available } }), { refresh: ['products'] });
  const cats = categories.data?.categories ?? [];
  const name = (id: string) => cats.find((c) => c._id === id)?.name ?? '—';
  return (
    <Page title="Products" description="Your menu, prices, tax and stock." actions={
      <>
        <Input label="Search" type="search" value={search} onChange={(e) => setSearch(e.target.value)} />
        <button className="btn" disabled={!cats.length} onClick={() => setEditing('new')}><Plus size={16} aria-hidden /> Add product</button>
      </>
    }>
      <div className="panel">
        {categories.data && !cats.length && <Empty title="Create a category first"><Link className="btn" to="/owner/categories">Go to categories</Link></Empty>}
        <Load query={products}>
          {(d) => {
            const rows = d.products.filter((p) => p.name.toLowerCase().includes(search.toLowerCase()));
            if (!rows.length) return <Empty title="No products"><p>Added products appear here and in the POS.</p></Empty>;
            return (
              <div className="table-wrap">
                <table className="data">
                  <thead><tr><th>Product</th><th>Category</th><th className="num">Price</th><th className="num">Tax</th><th>Stock</th><th>Status</th><th><span className="sr-only">Actions</span></th></tr></thead>
                  <tbody>
                    {rows.map((p) => (
                      <tr key={p._id}>
                        <td><div className="row" style={{ flexWrap: 'nowrap' }}>{p.imageUrl ? <img className="thumb" src={p.imageUrl} alt="" /> : <span className="thumb"><Coffee size={18} aria-hidden /></span>}<strong>{p.name}</strong></div></td>
                        <td>{name(p.categoryId)}</td><td className="num">{inr(p.price)}</td><td className="num">{p.taxBps / 100}%</td>
                        <td>{p.trackStock ? <button className={`btn sm ${p.stock <= p.lowStockAt ? 'danger' : 'ghost'}`} onClick={() => setStockFor(p)}>{p.stock} {p.stock <= p.lowStockAt ? '· low' : ''}</button> : <span className="muted">Not tracked</span>}</td>
                        <td>{!p.active ? <span className="badge bad">Inactive</span> : <button className="btn ghost sm" onClick={() => toggle.mutate(p)}>{p.available ? 'Available' : 'Unavailable'}</button>}</td>
                        <td className="num"><button className="btn ghost sm" onClick={() => setEditing(p)}>Edit</button></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );
          }}
        </Load>
      </div>
      {editing && <ProductModal product={editing === 'new' ? undefined : editing} categories={cats} onClose={() => setEditing(null)} />}
      {stockFor && <StockModal product={stockFor} onClose={() => setStockFor(null)} />}
    </Page>
  );
}

function ProductModal({ product, categories, onClose }: { product?: Product; categories: Category[]; onClose: () => void }) {
  const [imageUrl, setImage] = useState(product?.imageUrl ?? '');
  const [track, setTrack] = useState(product?.trackStock ?? false);
  const options = { refresh: ['products', 'notifications'], onSuccess: onClose };
  const save = useAction((body: object) => api(product ? `/cafe/products/${product._id}` : '/cafe/products', { method: product ? 'PATCH' : 'POST', body }), { ...options, success: 'Product saved' });
  const remove = useAction(() => api(`/cafe/products/${product!._id}`, { method: 'DELETE' }), { ...options, success: 'Product removed' });
  const submit = (e: FormEvent<HTMLFormElement>) => {
    const v = formValues(e);
    save.mutate({
      name: v.name, description: v.description, categoryId: v.categoryId, price: toPaise(v.price!), taxBps: Math.round(Number(v.tax) * 100), imageUrl,
      available: v.available === 'on', active: v.active === 'on', trackStock: track,
      ...(track ? { lowStockAt: Number(v.lowStockAt) } : {}),
      ...(!product && track ? { stock: Number(v.stock) } : {}),
    });
  };
  return (
    <Modal title={product ? 'Edit product' : 'New product'} onClose={onClose}>
      <form className="form-grid" onSubmit={submit}>
        <Input label="Name" name="name" required maxLength={80} defaultValue={product?.name} className="full" />
        <Textarea label="Description" name="description" maxLength={300} defaultValue={product?.description} className="full" />
        <Select label="Category" name="categoryId" required defaultValue={product?.categoryId}>
          {categories.map((c) => <option key={c._id} value={c._id}>{c.name}</option>)}
        </Select>
        <Input label="Price (₹)" name="price" type="number" min="0" step="0.01" required defaultValue={product ? product.price / 100 : ''} />
        <Input label="Tax (GST %)" name="tax" type="number" min="0" max="40" step="0.01" required defaultValue={product ? product.taxBps / 100 : 5} />
        <div className="stack">
          <Check label="Available to sell" name="available" defaultChecked={product?.available ?? true} />
          <Check label="Active on the menu" name="active" defaultChecked={product?.active ?? true} />
          <Check label="Track stock" checked={track} onChange={(e) => setTrack(e.target.checked)} />
        </div>
        {track && !product && <Input label="Opening stock" name="stock" type="number" min="0" required defaultValue={0} />}
        {track && <Input label="Warn when at or below" name="lowStockAt" type="number" min="0" required defaultValue={product?.lowStockAt ?? 5} />}
        <div className="full"><ImageUpload label="Photograph" value={imageUrl} onChange={setImage} /></div>
        <div className="full row between">
          <button className="btn" disabled={save.isPending}>Save product</button>
          {product && <button type="button" className="btn ghost" onClick={() => window.confirm(`Remove ${product.name}?`) && remove.mutate()}>Remove</button>}
        </div>
      </form>
    </Modal>
  );
}

function StockModal({ product, onClose }: { product: Product; onClose: () => void }) {
  const history = useApi<{ movements: { _id: string; delta: number; reason: string; createdAt: string }[] }>(['stock', product._id], `/cafe/products/${product._id}/stock`);
  const adjust = useAction((body: object) => api(`/cafe/products/${product._id}/stock`, { method: 'POST', body }), { success: 'Stock updated', refresh: ['products', 'notifications', 'stock'], onSuccess: onClose });
  return (
    <Modal title={`Stock: ${product.name}`} onClose={onClose}>
      <p>Current quantity: <strong>{product.stock}</strong></p>
      <form className="form-grid" onSubmit={(e) => { const v = formValues(e); adjust.mutate({ delta: Number(v.delta), reason: v.reason }); }}>
        <Input label="Change (+ or -)" name="delta" type="number" required />
        <Input label="Reason" name="reason" required maxLength={120} placeholder="Delivery, wastage, count" />
        <div className="full"><button className="btn" disabled={adjust.isPending}>Apply adjustment</button></div>
      </form>
      <h3 style={{ marginTop: 24 }}>History</h3>
      <Load query={history} rows={2}>
        {(d) => !d.movements.length ? <p className="muted small">No movements yet.</p> : (
          <table className="data"><tbody>{d.movements.map((m) => <tr key={m._id}><td>{when(m.createdAt)}</td><td>{m.reason}</td><td className="num">{m.delta > 0 ? `+${m.delta}` : m.delta}</td></tr>)}</tbody></table>
        )}
      </Load>
    </Modal>
  );
}

export function Categories() {
  const query = useApi<{ categories: Category[] }>(['categories'], '/cafe/categories');
  const [editing, setEditing] = useState<Category | 'new' | null>(null);
  const current = editing && editing !== 'new' ? editing : undefined;
  const options = { refresh: ['categories'], onSuccess: () => setEditing(null) };
  const save = useAction((body: object) => api(current ? `/cafe/categories/${current._id}` : '/cafe/categories', { method: current ? 'PATCH' : 'POST', body }), { ...options, success: 'Category saved' });
  const remove = useAction(() => api(`/cafe/categories/${current!._id}`, { method: 'DELETE' }), { ...options, success: 'Category deleted' });
  return (
    <Page title="Categories" description="Group your menu. Lower order numbers show first." actions={<button className="btn" onClick={() => setEditing('new')}><Plus size={16} aria-hidden /> Add category</button>}>
      <div className="panel">
        <Load query={query}>
          {(d) => !d.categories.length ? <Empty title="No categories yet"><p>Start with Coffee, Cold drinks or Bakery.</p></Empty> : (
            <div className="table-wrap"><table className="data">
              <thead><tr><th>Order</th><th>Name</th><th>Description</th><th>Status</th><th><span className="sr-only">Actions</span></th></tr></thead>
              <tbody>{d.categories.map((c) => (
                <tr key={c._id}><td>{c.sortOrder}</td><td><strong>{c.name}</strong></td><td className="muted">{c.description}</td>
                  <td><span className={`badge ${c.active ? 'good' : 'bad'}`}>{c.active ? 'Active' : 'Hidden'}</span></td>
                  <td className="num"><button className="btn ghost sm" onClick={() => setEditing(c)}>Edit</button></td></tr>
              ))}</tbody>
            </table></div>
          )}
        </Load>
      </div>
      {editing && (
        <Modal title={current ? 'Edit category' : 'New category'} onClose={() => setEditing(null)}>
          <form className="stack" onSubmit={(e) => { const v = formValues(e); save.mutate({ name: v.name, description: v.description, sortOrder: Number(v.sortOrder), active: v.active === 'on' }); }}>
            <Input label="Name" name="name" required maxLength={60} defaultValue={current?.name} />
            <Input label="Description" name="description" maxLength={200} defaultValue={current?.description} />
            <Input label="Display order" name="sortOrder" type="number" min="0" max="1000" required defaultValue={current?.sortOrder ?? query.data?.categories.length ?? 0} />
            <Check label="Show in POS" name="active" defaultChecked={current?.active ?? true} />
            <div className="row between">
              <button className="btn" disabled={save.isPending}>Save category</button>
              {current && <button type="button" className="btn ghost" onClick={() => window.confirm(`Delete ${current.name}?`) && remove.mutate()}>Delete</button>}
            </div>
          </form>
        </Modal>
      )}
    </Page>
  );
}
