import { useEffect, useMemo, useState } from 'react';
import { supabase } from './supabaseClient';
import PlatformQrCode from './components/PlatformQrCode';

const CATEGORY_TABS = ['All', 'Drink', 'Food'];
const NICKNAME_STORAGE_KEY = 'bar_bigshan_nickname_v1';

function formatCurrency(amount) {
  return `${Number(amount || 0).toLocaleString('fr-FR')} FCFA`;
}

function formatTime(value) {
  if (!value) return '';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
}

function getIsAdminPath() {
  if (typeof window === 'undefined') return false;
  const path = window.location.pathname.replace(/\/+$/, '') || '/';
  return path === '/admin' || path.endsWith('/admin');
}

function normalizeNickname(name) {
  return String(name || '').trim().toLowerCase();
}

function getCustomerOrderName(order) {
  return order.customer_name || order.table_number || 'Guest';
}

function isOrderCancelled(order) {
  return Boolean(order.is_cancelled) || order.status === 'cancelled';
}

export default function App() {
  const [isAdmin, setIsAdmin] = useState(() => getIsAdminPath());
  const [nickname, setNickname] = useState(() => {
    try {
      return localStorage.getItem(NICKNAME_STORAGE_KEY) || '';
    } catch {
      return '';
    }
  });

  const [menuItems, setMenuItems] = useState([]);
  const [cart, setCart] = useState({}); // { [itemId]: { item, qty } }
  const [submitting, setSubmitting] = useState(false);
  const [orderNotice, setOrderNotice] = useState('');
  const [orders, setOrders] = useState([]);
  const [loadingMenu, setLoadingMenu] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');

  // UI-only state
  const [category, setCategory] = useState('All');
  const [sheetOpen, setSheetOpen] = useState(false);
  const [qrModalOpen, setQrModalOpen] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);

  // Admin inline order editor state: { [orderId]: { items: Array, saving: boolean } }
  const [editingOrders, setEditingOrders] = useState({});

  const customerOrderUrl = useMemo(() => {
    if (typeof window === 'undefined') return '/';
    return `${window.location.origin}/`;
  }, []);

  const qrImageUrl = useMemo(() => {
    return `https://api.qrserver.com/v1/create-qr-code/?size=240x240&margin=12&data=${encodeURIComponent(
      customerOrderUrl
    )}`;
  }, [customerOrderUrl]);

  // Keep /admin vs / in sync on browser navigation
  useEffect(() => {
    const onPopState = () => setIsAdmin(getIsAdminPath());
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  // Sync outer body background to current view so edges match cleanly
  useEffect(() => {
    document.body.style.background = isAdmin ? '#edf0ee' : '#0e2621';
  }, [isAdmin]);

  // Save nickname in localStorage so returning clients still see their orders
  useEffect(() => {
    try {
      const trimmed = nickname.trim();
      if (trimmed) {
        localStorage.setItem(NICKNAME_STORAGE_KEY, trimmed);
      } else {
        localStorage.removeItem(NICKNAME_STORAGE_KEY);
      }
    } catch {
      // Ignore storage access errors
    }
  }, [nickname]);

  // Load available menu items
  useEffect(() => {
    async function loadMenu() {
      setLoadingMenu(true);
      const { data, error } = await supabase
        .from('menu_items')
        .select('*')
        .eq('available', true)
        .order('category', { ascending: true })
        .order('name', { ascending: true });

      if (error) {
        setErrorMsg(`Menu error: ${error.message}`);
      } else {
        setMenuItems(data || []);
      }
      setLoadingMenu(false);
    }
    loadMenu();
  }, []);

  // Load orders + subscribe to Supabase Realtime
  useEffect(() => {
    async function loadOrders() {
      const { data, error } = await supabase
        .from('orders')
        .select('*')
        .order('created_at', { ascending: false });

      if (error) {
        setErrorMsg(`Orders error: ${error.message}`);
      } else if (data) {
        setOrders(data);
      }
    }
    loadOrders();

    const channel = supabase
      .channel('orders-live-sync')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'orders' },
        (payload) => {
          if (payload.eventType === 'INSERT') {
            setOrders((prev) =>
              prev.some((o) => o.id === payload.new.id)
                ? prev
                : [payload.new, ...prev]
            );
          } else if (payload.eventType === 'UPDATE') {
            setOrders((prev) =>
              prev.map((o) => (o.id === payload.new.id ? payload.new : o))
            );
          } else if (payload.eventType === 'DELETE') {
            setOrders((prev) => prev.filter((o) => o.id !== payload.old.id));
          }
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, []);

  const cartList = useMemo(() => Object.values(cart), [cart]);

  const cartCount = useMemo(
    () => cartList.reduce((sum, entry) => sum + entry.qty, 0),
    [cartList]
  );

  const runningTotal = useMemo(
    () =>
      cartList.reduce(
        (sum, entry) => sum + Number(entry.item.price) * entry.qty,
        0
      ),
    [cartList]
  );

  const visibleMenu = useMemo(() => {
    if (category === 'All') return menuItems;
    return menuItems.filter(
      (item) =>
        String(item.category || '').toLowerCase() === category.toLowerCase()
    );
  }, [menuItems, category]);

  // Orders belonging to the current customer's nickname
  const myOrders = useMemo(() => {
    const key = normalizeNickname(nickname);
    if (!key) return [];
    return orders.filter(
      (o) => normalizeNickname(getCustomerOrderName(o)) === key
    );
  }, [orders, nickname]);

  // Active (non-cancelled) orders & total for Admin
  const activeOrders = useMemo(
    () => orders.filter((o) => !isOrderCancelled(o)),
    [orders]
  );

  const activeTotal = useMemo(
    () => activeOrders.reduce((sum, o) => sum + Number(o.total || 0), 0),
    [activeOrders]
  );

  const cancelledCount = useMemo(
    () => orders.filter((o) => isOrderCancelled(o)).length,
    [orders]
  );

  function addItem(item) {
    setOrderNotice('');
    setCart((prev) => {
      const existing = prev[item.id];
      const nextQty = existing ? existing.qty + 1 : 1;
      return {
        ...prev,
        [item.id]: { item, qty: nextQty },
      };
    });
  }

  function updateQty(itemId, delta) {
    setCart((prev) => {
      const existing = prev[itemId];
      if (!existing) return prev;
      const nextQty = existing.qty + delta;
      const copy = { ...prev };
      if (nextQty <= 0) {
        delete copy[itemId];
      } else {
        copy[itemId] = { ...existing, qty: nextQty };
      }
      return copy;
    });
  }

  async function submitOrder(e) {
    e.preventDefault();
    const cleanName = nickname.trim();
    if (!cleanName) {
      setErrorMsg('Please enter your nickname before placing an order.');
      return;
    }
    if (cartList.length === 0) return;

    setSubmitting(true);
    setErrorMsg('');
    setOrderNotice('');

    const payloadItems = cartList.map(({ item, qty }) => ({
      id: item.id,
      name: item.name,
      category: item.category,
      price: Number(item.price),
      qty,
      line_total: Number(item.price) * qty,
    }));

    const { data, error } = await supabase
      .from('orders')
      .insert([
        {
          customer_name: cleanName,
          table_number: cleanName, // keeps compatibility with legacy schemas
          items: payloadItems,
          total: runningTotal,
          status: 'pending',
          is_cancelled: false,
          is_modified: false,
          previous_items: null,
          previous_total: null,
        },
      ])
      .select()
      .single();

    setSubmitting(false);

    if (error) {
      setErrorMsg(`Could not send order: ${error.message}`);
      return;
    }

    if (data) {
      setOrders((prev) =>
        prev.some((o) => o.id === data.id) ? prev : [data, ...prev]
      );
    }

    setCart({});
    setSheetOpen(false);
    setOrderNotice(
      `Order sent for ${cleanName} (${formatCurrency(runningTotal)}). You can track updates below.`
    );
  }

  // Admin: open editor for an order
  function startEditingOrder(order) {
    const clonedItems = (order.items || []).map((line, idx) => ({
      id: line.id ?? `${order.id}-${idx}`,
      name: line.name,
      category: line.category || 'Drink',
      price: Number(line.price || 0),
      qty: Number(line.qty || 1),
      line_total: Number(line.price || 0) * Number(line.qty || 1),
    }));

    setEditingOrders((prev) => ({
      ...prev,
      [order.id]: { items: clonedItems, saving: false },
    }));
  }

  function cancelEditingOrder(orderId) {
    setEditingOrders((prev) => {
      const next = { ...prev };
      delete next[orderId];
      return next;
    });
  }

  function adjustDraftItemQty(orderId, index, delta) {
    setEditingOrders((prev) => {
      const draft = prev[orderId];
      if (!draft) return prev;
      const nextItems = draft.items
        .map((item, idx) => {
          if (idx !== index) return item;
          const nextQty = item.qty + delta;
          return {
            ...item,
            qty: nextQty,
            line_total: Number(item.price) * Math.max(0, nextQty),
          };
        })
        .filter((item) => item.qty > 0);

      return {
        ...prev,
        [orderId]: { ...draft, items: nextItems },
      };
    });
  }

  function addMenuItemToDraft(orderId, menuItem) {
    setEditingOrders((prev) => {
      const draft = prev[orderId];
      if (!draft) return prev;
      const existingIdx = draft.items.findIndex(
        (line) => line.id === menuItem.id || line.name === menuItem.name
      );

      let nextItems;
      if (existingIdx >= 0) {
        nextItems = draft.items.map((line, idx) => {
          if (idx !== existingIdx) return line;
          const nextQty = line.qty + 1;
          return {
            ...line,
            qty: nextQty,
            line_total: Number(line.price) * nextQty,
          };
        });
      } else {
        nextItems = [
          ...draft.items,
          {
            id: menuItem.id,
            name: menuItem.name,
            category: menuItem.category,
            price: Number(menuItem.price),
            qty: 1,
            line_total: Number(menuItem.price),
          },
        ];
      }

      return {
        ...prev,
        [orderId]: { ...draft, items: nextItems },
      };
    });
  }

  async function saveModifiedOrder(order) {
    const draft = editingOrders[order.id];
    if (!draft) return;

    if (draft.items.length === 0) {
      await cancelOrderByAdmin(order);
      cancelEditingOrder(order.id);
      return;
    }

    const nextTotal = draft.items.reduce(
      (sum, line) => sum + Number(line.price) * Number(line.qty),
      0
    );

    const prevSnapshotItems = order.is_modified
      ? order.previous_items
      : order.items;
    const prevSnapshotTotal = order.is_modified
      ? order.previous_total
      : order.total;

    setEditingOrders((prev) => ({
      ...prev,
      [order.id]: { ...draft, saving: true },
    }));
    setErrorMsg('');

    const { data, error } = await supabase
      .from('orders')
      .update({
        items: draft.items,
        total: nextTotal,
        is_modified: true,
        previous_items: prevSnapshotItems,
        previous_total: prevSnapshotTotal,
      })
      .eq('id', order.id)
      .select()
      .single();

    if (error) {
      setErrorMsg(`Could not update order: ${error.message}`);
      setEditingOrders((prev) => ({
        ...prev,
        [order.id]: { ...draft, saving: false },
      }));
      return;
    }

    if (data) {
      setOrders((prev) => prev.map((o) => (o.id === data.id ? data : o)));
    }

    cancelEditingOrder(order.id);
  }

  // Admin: cancel/remove order so customer sees it barred/struck-through
  async function cancelOrderByAdmin(order) {
    setErrorMsg('');
    const { data, error } = await supabase
      .from('orders')
      .update({
        is_cancelled: true,
        status: 'cancelled',
      })
      .eq('id', order.id)
      .select()
      .single();

    if (error) {
      setErrorMsg(`Could not cancel order: ${error.message}`);
      return;
    }

    if (data) {
      setOrders((prev) => prev.map((o) => (o.id === data.id ? data : o)));
    }
  }

  async function copyCustomerLink() {
    try {
      await navigator.clipboard.writeText(customerOrderUrl);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      setErrorMsg('Could not copy link automatically. Copy it directly from the box.');
    }
  }

  return (
    <div className={`bb-app ${isAdmin ? 'bb-admin' : 'bb-customer'}`}>
      <style>{CSS}</style>

      <header className="bb-header">
        <div className="bb-brand">
          <h1>Bar Bigshan</h1>
          <p>
            {isAdmin
              ? 'Counter control (/admin)'
              : nickname.trim()
                ? `Ordering as ${nickname.trim()}`
                : 'Enter your nickname to order'}
          </p>
        </div>

        {isAdmin && (
          <div className="bb-admin-actions">
            <button
              type="button"
              className="bb-qr-btn"
              onClick={() => setQrModalOpen(true)}
            >
              QR &amp; Link
            </button>
          </div>
        )}
      </header>

      {errorMsg && (
        <div className="bb-alert bb-alert-error" role="alert">
          <span>{errorMsg}</span>
          <button
            type="button"
            onClick={() => setErrorMsg('')}
            aria-label="Dismiss error"
          >
            ×
          </button>
        </div>
      )}

      {orderNotice && (
        <div className="bb-alert bb-alert-ok" role="status">
          <span>{orderNotice}</span>
          <button
            type="button"
            onClick={() => setOrderNotice('')}
            aria-label="Dismiss message"
          >
            ×
          </button>
        </div>
      )}

      {!isAdmin ? (
        <main className="bb-customer-layout">
          <section className="bb-menu" aria-labelledby="menu-title">
            <h2 id="menu-title" className="bb-sr-only">
              Menu
            </h2>

            <div className="bb-tabs" role="tablist" aria-label="Menu categories">
              {CATEGORY_TABS.map((tab) => (
                <button
                  key={tab}
                  type="button"
                  role="tab"
                  aria-selected={category === tab}
                  className={category === tab ? 'is-active' : ''}
                  onClick={() => setCategory(tab)}
                >
                  {tab}
                </button>
              ))}
            </div>

            {loadingMenu ? (
              <p className="bb-empty">Loading menu...</p>
            ) : menuItems.length === 0 ? (
              <p className="bb-empty">
                No menu items found. Add items in Supabase <code>menu_items</code>.
              </p>
            ) : visibleMenu.length === 0 ? (
              <p className="bb-empty">
                Nothing available in this category right now.
              </p>
            ) : (
              <ul className="bb-items">
                {visibleMenu.map((item) => {
                  const qty = cart[item.id]?.qty || 0;
                  return (
                    <li
                      key={item.id}
                      className={`bb-item ${qty > 0 ? 'in-cart' : ''}`}
                    >
                      <div className="bb-item-info">
                        <strong>{item.name}</strong>
                        <span className="bb-item-cat">{item.category}</span>
                        <span className="bb-item-price">
                          {formatCurrency(item.price)}
                        </span>
                      </div>
                      {qty === 0 ? (
                        <button
                          type="button"
                          className="bb-add"
                          onClick={() => addItem(item)}
                          aria-label={`Add ${item.name}`}
                        >
                          Add
                        </button>
                      ) : (
                        <div className="bb-stepper">
                          <button
                            type="button"
                            onClick={() => updateQty(item.id, -1)}
                            aria-label={`Remove one ${item.name}`}
                          >
                            −
                          </button>
                          <span aria-live="polite">{qty}</span>
                          <button
                            type="button"
                            onClick={() => updateQty(item.id, 1)}
                            aria-label={`Add one more ${item.name}`}
                          >
                            +
                          </button>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}

            {/* Live orders placed by this customer's nickname */}
            <section className="bb-my-orders" aria-label="Your orders">
              <div className="bb-my-orders-head">
                <h2>Your orders</h2>
                {nickname.trim() && (
                  <span>for {nickname.trim()}</span>
                )}
              </div>

              {!nickname.trim() ? (
                <>
                  <p className="bb-empty">
                    Enter your nickname in your receipt to view and track your orders here.
                  </p>
                  <PlatformQrCode />
                </>
              ) : myOrders.length === 0 ? (
                <p className="bb-empty">
                  No orders yet under <strong>{nickname.trim()}</strong>.
                </p>
              ) : (
                <ul className="bb-client-order-list">
                  {myOrders.map((order) => {
                    const cancelled = isOrderCancelled(order);
                    const modified = Boolean(order.is_modified) && !cancelled;

                    return (
                      <li
                        key={order.id}
                        className={`bb-client-order ${
                          cancelled ? 'is-cancelled' : ''
                        } ${modified ? 'is-modified' : ''}`}
                      >
                        <div className="bb-client-order-top">
                          <div>
                            <strong>Order #{String(order.id).slice(0, 6)}</strong>
                            <span className="bb-client-order-time">
                              {formatTime(order.created_at)}
                            </span>
                          </div>

                          {cancelled ? (
                            <span className="bb-client-tag is-barred">
                              Barred / Cancelled
                            </span>
                          ) : modified ? (
                            <span className="bb-client-tag is-edited">
                              Modified by counter
                            </span>
                          ) : (
                            <span className="bb-client-tag">Sent</span>
                          )}
                        </div>

                        <ul className="bb-client-lines">
                          {(order.items || []).map((line, idx) => (
                            <li key={idx}>
                              <span>
                                <b>{line.qty}×</b> {line.name}
                              </span>
                              <span>{formatCurrency(line.line_total)}</span>
                            </li>
                          ))}
                        </ul>

                        {modified && Array.isArray(order.previous_items) && (
                          <div className="bb-prev-note">
                            <small>
                              Previous items:{' '}
                              {order.previous_items
                                .map((p) => `${p.qty}× ${p.name}`)
                                .join(', ')}{' '}
                              ({formatCurrency(order.previous_total)})
                            </small>
                          </div>
                        )}

                        <div className="bb-client-total">
                          <span>Total</span>
                          <div className="bb-client-total-vals">
                            {modified && order.previous_total != null && (
                              <s className="bb-old-total">
                                {formatCurrency(order.previous_total)}
                              </s>
                            )}
                            <strong>{formatCurrency(order.total)}</strong>
                          </div>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          </section>

          {sheetOpen && (
            <button
              type="button"
              className="bb-backdrop"
              aria-label="Close receipt"
              onClick={() => setSheetOpen(false)}
            />
          )}

          <aside
            className={`bb-receipt ${sheetOpen ? 'is-open' : ''}`}
            aria-label="Your order"
          >
            <div className="bb-receipt-body">
              <div className="bb-receipt-head">
                <h2>Your receipt</h2>
                <button
                  type="button"
                  className="bb-close"
                  onClick={() => setSheetOpen(false)}
                  aria-label="Close receipt"
                >
                  ×
                </button>
              </div>

              <form onSubmit={submitOrder}>
                <label className="bb-nickname-field">
                  <span>Your nickname</span>
                  <input
                    type="text"
                    placeholder="e.g. Kouassi, Moussa, Awa"
                    value={nickname}
                    onChange={(e) => setNickname(e.target.value)}
                    required
                  />
                </label>

                {cartList.length === 0 ? (
                  <p className="bb-receipt-empty">
                    Tap Add on any drink or food and it appears here with its price.
                  </p>
                ) : (
                  <ul className="bb-lines">
                    {cartList.map(({ item, qty }) => (
                      <li key={item.id}>
                        <div className="bb-line-name">
                          <span>{item.name}</span>
                          <small>
                            {formatCurrency(item.price)} × {qty}
                          </small>
                        </div>
                        <div className="bb-line-controls">
                          <div className="bb-stepper bb-stepper-sm">
                            <button
                              type="button"
                              onClick={() => updateQty(item.id, -1)}
                              aria-label={`Remove one ${item.name}`}
                            >
                              −
                            </button>
                            <span>{qty}</span>
                            <button
                              type="button"
                              onClick={() => updateQty(item.id, 1)}
                              aria-label={`Add one more ${item.name}`}
                            >
                              +
                            </button>
                          </div>
                          <strong>{formatCurrency(Number(item.price) * qty)}</strong>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}

                <div className="bb-total">
                  <span>Total</span>
                  <strong>{formatCurrency(runningTotal)}</strong>
                </div>

                <button
                  type="submit"
                  className="bb-primary"
                  disabled={
                    submitting || cartList.length === 0 || !nickname.trim()
                  }
                >
                  {submitting ? 'Sending order...' : 'Place order'}
                </button>
              </form>
            </div>
          </aside>

          {cartCount > 0 && !sheetOpen && (
            <button
              type="button"
              className="bb-cartbar"
              onClick={() => setSheetOpen(true)}
            >
              <span className="bb-cartbar-count">{cartCount}</span>
              <span className="bb-cartbar-label">View my order</span>
              <strong>{formatCurrency(runningTotal)}</strong>
            </button>
          )}
        </main>
      ) : (
        <main className="bb-dashboard">
          <section className="bb-stats" aria-label="Orders summary">
            <div className="bb-stat bb-stat-main">
              <span>Active total</span>
              <strong>{formatCurrency(activeTotal)}</strong>
            </div>
            <div className="bb-stat">
              <span>Active orders</span>
              <strong>{activeOrders.length}</strong>
            </div>
            <div className="bb-stat">
              <span>Cancelled / barred</span>
              <strong>{cancelledCount}</strong>
            </div>
          </section>

          <div className="bb-filterbar">
            <h2>Incoming orders</h2>
            <span className="bb-live-pill">Live sync</span>
          </div>

          {orders.length === 0 ? (
            <p className="bb-empty">
              No orders yet. Share the customer link or QR code to receive orders.
            </p>
          ) : (
            <ul className="bb-orders">
              {orders.map((order) => {
                const cancelled = isOrderCancelled(order);
                const draft = editingOrders[order.id];
                const draftTotal = draft
                  ? draft.items.reduce(
                      (sum, line) => sum + Number(line.price) * Number(line.qty),
                      0
                    )
                  : Number(order.total || 0);

                return (
                  <li
                    key={order.id}
                    className={`bb-order ${cancelled ? 'is-cancelled' : ''}`}
                  >
                    <div className="bb-order-top">
                      <div>
                        <span className="bb-order-name">
                          {getCustomerOrderName(order)}
                        </span>
                        <span className="bb-order-time">
                          {formatTime(order.created_at)}
                        </span>
                      </div>

                      <div className="bb-order-tags">
                        {order.is_modified && !cancelled && (
                          <span className="bb-tag-modified">Modified</span>
                        )}
                        {cancelled && (
                          <span className="bb-tag-cancelled">Cancelled</span>
                        )}
                      </div>
                    </div>

                    {!draft ? (
                      <>
                        <ul className="bb-order-lines">
                          {(order.items || []).map((line, idx) => (
                            <li key={idx}>
                              <span>
                                <b>{line.qty}×</b> {line.name}
                              </span>
                              <span>{formatCurrency(line.line_total)}</span>
                            </li>
                          ))}
                        </ul>

                        <div className="bb-order-total">
                          <span>Total</span>
                          <strong>{formatCurrency(order.total)}</strong>
                        </div>

                        {!cancelled && (
                          <div className="bb-admin-row">
                            <button
                              type="button"
                              className="bb-btn-edit"
                              onClick={() => startEditingOrder(order)}
                            >
                              Modify order
                            </button>
                            <button
                              type="button"
                              className="bb-btn-cancel"
                              onClick={() => cancelOrderByAdmin(order)}
                            >
                              Cancel order
                            </button>
                          </div>
                        )}
                      </>
                    ) : (
                      <div className="bb-editor">
                        <ul className="bb-editor-lines">
                          {draft.items.map((line, idx) => (
                            <li key={`${line.id}-${idx}`}>
                              <div className="bb-editor-item-meta">
                                <strong>{line.name}</strong>
                                <small>{formatCurrency(line.price)} each</small>
                              </div>
                              <div className="bb-editor-qty">
                                <button
                                  type="button"
                                  onClick={() =>
                                    adjustDraftItemQty(order.id, idx, -1)
                                  }
                                  aria-label={`Decrease ${line.name}`}
                                >
                                  −
                                </button>
                                <span>{line.qty}</span>
                                <button
                                  type="button"
                                  onClick={() =>
                                    adjustDraftItemQty(order.id, idx, 1)
                                  }
                                  aria-label={`Increase ${line.name}`}
                                >
                                  +
                                </button>
                              </div>
                            </li>
                          ))}
                        </ul>

                        {menuItems.length > 0 && (
                          <label className="bb-add-select">
                            <span>Add menu item</span>
                            <select
                              defaultValue=""
                              onChange={(e) => {
                                const found = menuItems.find(
                                  (m) => String(m.id) === e.target.value
                                );
                                if (found) {
                                  addMenuItemToDraft(order.id, found);
                                  e.target.value = '';
                                }
                              }}
                            >
                              <option value="" disabled>
                                Choose item to add...
                              </option>
                              {menuItems.map((m) => (
                                <option key={m.id} value={m.id}>
                                  {m.name} ({formatCurrency(m.price)})
                                </option>
                              ))}
                            </select>
                          </label>
                        )}

                        <div className="bb-order-total">
                          <span>Updated total</span>
                          <strong>{formatCurrency(draftTotal)}</strong>
                        </div>

                        <div className="bb-admin-row">
                          <button
                            type="button"
                            className="bb-btn-save"
                            disabled={draft.saving}
                            onClick={() => saveModifiedOrder(order)}
                          >
                            {draft.saving ? 'Saving...' : 'Save changes'}
                          </button>
                          <button
                            type="button"
                            className="bb-btn-ghost"
                            disabled={draft.saving}
                            onClick={() => cancelEditingOrder(order.id)}
                          >
                            Keep original
                          </button>
                        </div>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}

          {qrModalOpen && (
            <div
              className="bb-modal-backdrop"
              role="dialog"
              aria-modal="true"
              aria-label="Customer QR code and link"
            >
              <div className="bb-modal">
                <div className="bb-modal-head">
                  <h2>Customer ordering QR</h2>
                  <button
                    type="button"
                    className="bb-close"
                    onClick={() => setQrModalOpen(false)}
                    aria-label="Close modal"
                  >
                    ×
                  </button>
                </div>

                <p className="bb-modal-copy">
                  Customers who scan this QR code or open the link go straight to the
                  menu and enter their nickname.
                </p>

                <div className="bb-qr-box">
                  <img
                    src={qrImageUrl}
                    alt={`QR code for ${customerOrderUrl}`}
                    width={220}
                    height={220}
                  />
                </div>

                <div className="bb-link-row">
                  <input type="text" readOnly value={customerOrderUrl} />
                  <button
                    type="button"
                    className="bb-btn-save"
                    onClick={copyCustomerLink}
                  >
                    {copiedLink ? 'Copied!' : 'Copy link'}
                  </button>
                </div>
              </div>
            </div>
          )}
        </main>
      )}
    </div>
  );
}

const CSS = `
@import url('https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:wght@500;700&family=Figtree:wght@400;500;600&display=swap');

.bb-app {
  --bg: #0e2621;
  --panel: #153630;
  --panel-2: #1c443c;
  --line: rgba(241, 234, 219, 0.14);
  --text: #f1eadb;
  --muted: #9db3aa;
  --accent: #d8a24a;
  --accent-ink: #2a1d05;
  --paper: #f1eadb;
  --paper-ink: #1d2a25;
  --danger-bg: #5a1f1a;
  --danger-text: #ffd9d3;
  --ok-bg: #1f5a3b;
  --ok-text: #d9f6e4;

  min-height: 100vh;
  background: var(--bg);
  color: var(--text);
  font-family: 'Figtree', system-ui, -apple-system, 'Segoe UI', sans-serif;
  font-size: 16px;
  line-height: 1.45;
  padding: 0 16px 120px;
  box-sizing: border-box;
}

.bb-app.bb-admin {
  --bg: #edf0ee;
  --panel: #ffffff;
  --panel-2: #f4f6f5;
  --line: #d9dfdc;
  --text: #17231f;
  --muted: #5e6d67;
  --accent: #8a5a00;
  --accent-ink: #ffffff;
  --danger-bg: #fde4e0;
  --danger-text: #8a1f12;
  --ok-bg: #d8f3e3;
  --ok-text: #14683a;
  padding-bottom: 48px;
}

.bb-app *,
.bb-app *::before,
.bb-app *::after {
  box-sizing: border-box;
}

.bb-app h1,
.bb-app h2 {
  font-family: 'Bricolage Grotesque', 'Figtree', system-ui, sans-serif;
  margin: 0;
}

.bb-app button {
  font-family: inherit;
  font-size: inherit;
  cursor: pointer;
}

.bb-app button:disabled {
  cursor: not-allowed;
}

.bb-app :focus-visible {
  outline: 3px solid var(--accent);
  outline-offset: 2px;
}

.bb-sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  margin: -1px;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
  white-space: nowrap;
  border: 0;
}

/* Header */
.bb-header {
  position: sticky;
  top: 0;
  z-index: 20;
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
  margin: 0 -16px 16px;
  padding: 14px 16px;
  background: var(--bg);
  border-bottom: 1px solid var(--line);
}
.bb-brand h1 {
  font-size: 22px;
  font-weight: 700;
  letter-spacing: -0.01em;
}
.bb-brand p {
  margin: 2px 0 0;
  color: var(--muted);
  font-size: 14px;
}

.bb-qr-btn {
  min-height: 40px;
  padding: 0 16px;
  border: 1px solid var(--line);
  border-radius: 999px;
  background: var(--panel);
  color: var(--text);
  font-weight: 600;
}

/* Alerts */
.bb-alert {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 12px;
  margin-bottom: 14px;
  padding: 12px 14px;
  border-radius: 10px;
  font-weight: 500;
}
.bb-alert button {
  border: 0;
  background: transparent;
  color: inherit;
  font-size: 22px;
  line-height: 1;
  padding: 0 4px;
}
.bb-alert-error {
  background: var(--danger-bg);
  color: var(--danger-text);
}
.bb-alert-ok {
  background: var(--ok-bg);
  color: var(--ok-text);
}

.bb-empty {
  color: var(--muted);
  padding: 18px 4px;
  margin: 0;
}
.bb-empty code {
  background: var(--panel);
  padding: 2px 6px;
  border-radius: 4px;
}

/* Category tabs */
.bb-tabs {
  position: sticky;
  top: 71px;
  z-index: 10;
  display: flex;
  gap: 8px;
  margin: 0 -16px 12px;
  padding: 10px 16px;
  background: var(--bg);
  overflow-x: auto;
}
.bb-tabs button {
  flex: 0 0 auto;
  min-height: 42px;
  padding: 0 22px;
  border: 1px solid var(--line);
  border-radius: 999px;
  background: transparent;
  color: var(--muted);
  font-weight: 600;
}
.bb-tabs button.is-active {
  background: var(--text);
  color: var(--bg);
  border-color: var(--text);
}

/* Menu items */
.bb-items {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  gap: 10px;
}
.bb-item {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
  padding: 14px 16px;
  background: var(--panel);
  border: 1px solid var(--line);
  border-radius: 14px;
}
.bb-item.in-cart {
  border-color: var(--accent);
}
.bb-item-info {
  display: grid;
  gap: 2px;
  min-width: 0;
}
.bb-item-info strong {
  font-size: 17px;
  font-weight: 600;
}
.bb-item-cat {
  color: var(--muted);
  font-size: 13px;
}
.bb-item-price {
  color: var(--accent);
  font-weight: 600;
}

.bb-add {
  min-height: 44px;
  min-width: 76px;
  padding: 0 18px;
  border: 1px solid var(--accent);
  border-radius: 999px;
  background: transparent;
  color: var(--accent);
  font-weight: 600;
}
.bb-add:active {
  background: var(--accent);
  color: var(--accent-ink);
}

.bb-stepper {
  display: inline-flex;
  align-items: center;
  background: var(--accent);
  color: var(--accent-ink);
  border-radius: 999px;
}
.bb-stepper button {
  width: 44px;
  height: 44px;
  border: 0;
  background: transparent;
  color: inherit;
  font-size: 22px;
  font-weight: 600;
  border-radius: 999px;
}
.bb-stepper span {
  min-width: 22px;
  text-align: center;
  font-weight: 700;
}
.bb-stepper-sm button {
  width: 36px;
  height: 36px;
  font-size: 18px;
}

/* Customer live order history */
.bb-my-orders {
  margin-top: 28px;
  padding-top: 20px;
  border-top: 1px solid var(--line);
}
.bb-my-orders-head {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  gap: 12px;
  margin-bottom: 12px;
}
.bb-my-orders-head h2 {
  font-size: 20px;
}
.bb-my-orders-head span {
  color: var(--muted);
  font-size: 14px;
}

.bb-client-order-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  gap: 12px;
}
.bb-client-order {
  display: grid;
  gap: 10px;
  padding: 14px 16px;
  background: var(--panel);
  border: 1px solid var(--line);
  border-radius: 14px;
}
.bb-client-order.is-modified {
  border-color: var(--accent);
}
.bb-client-order.is-cancelled {
  opacity: 0.72;
  border-color: rgba(255, 138, 122, 0.45);
  background: #1a2623;
}
.bb-client-order.is-cancelled .bb-client-lines,
.bb-client-order.is-cancelled .bb-client-total strong {
  text-decoration: line-through;
  color: var(--muted);
}

.bb-client-order-top {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 10px;
}
.bb-client-order-time {
  margin-left: 8px;
  color: var(--muted);
  font-size: 13px;
}

.bb-client-tag {
  padding: 3px 10px;
  border-radius: 999px;
  font-size: 12px;
  font-weight: 700;
  background: rgba(241, 234, 219, 0.12);
  color: var(--text);
}
.bb-client-tag.is-edited {
  background: rgba(216, 162, 74, 0.2);
  color: var(--accent);
}
.bb-client-tag.is-barred {
  background: rgba(214, 79, 64, 0.22);
  color: #ffb4aa;
}

.bb-client-lines {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  gap: 5px;
}
.bb-client-lines li {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  font-size: 15px;
}

.bb-prev-note {
  padding: 8px 10px;
  border-radius: 8px;
  background: rgba(216, 162, 74, 0.1);
  color: var(--muted);
}

.bb-client-total {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  padding-top: 8px;
  border-top: 1px solid var(--line);
}
.bb-client-total-vals {
  display: flex;
  align-items: baseline;
  gap: 8px;
}
.bb-old-total {
  color: var(--muted);
  font-size: 14px;
}
.bb-client-total strong {
  font-family: 'Bricolage Grotesque', 'Figtree', sans-serif;
  font-size: 18px;
}

/* Sticky cart bar (mobile) */
.bb-cartbar {
  position: fixed;
  left: 12px;
  right: 12px;
  z-index: 30;
  bottom: calc(12px + env(safe-area-inset-bottom, 0px));
  display: flex;
  align-items: center;
  gap: 12px;
  min-height: 58px;
  padding: 0 18px 0 12px;
  border: 0;
  border-radius: 16px;
  background: var(--accent);
  color: var(--accent-ink);
  box-shadow: 0 10px 30px rgba(0, 0, 0, 0.45);
  text-align: left;
}
.bb-cartbar-count {
  display: grid;
  place-items: center;
  min-width: 34px;
  height: 34px;
  padding: 0 8px;
  border-radius: 10px;
  background: var(--accent-ink);
  color: var(--accent);
  font-weight: 700;
}
.bb-cartbar-label {
  flex: 1;
  font-weight: 600;
}
.bb-cartbar strong {
  font-family: 'Bricolage Grotesque', 'Figtree', sans-serif;
  font-size: 17px;
}

/* Receipt drawer / panel */
.bb-backdrop {
  position: fixed;
  inset: 0;
  z-index: 40;
  border: 0;
  background: rgba(0, 0, 0, 0.55);
}
.bb-receipt {
  position: fixed;
  left: 0;
  right: 0;
  bottom: 0;
  z-index: 50;
  transform: translateY(110%);
  transition: transform 0.25s ease;
  max-height: 88vh;
  background: var(--paper);
  color: var(--paper-ink);
  border-radius: 18px 18px 0 0;
  padding-bottom: env(safe-area-inset-bottom, 0px);
}
.bb-receipt.is-open {
  transform: translateY(0);
}
.bb-receipt-body {
  max-height: 88vh;
  overflow-y: auto;
  padding: 18px 20px 24px;
}

.bb-receipt-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 12px;
}
.bb-receipt-head h2 {
  font-size: 22px;
}
.bb-close {
  width: 40px;
  height: 40px;
  border: 0;
  border-radius: 50%;
  background: rgba(29, 42, 37, 0.1);
  color: var(--paper-ink);
  font-size: 24px;
  line-height: 1;
}

.bb-nickname-field {
  display: grid;
  gap: 6px;
  margin-bottom: 14px;
  font-weight: 600;
}
.bb-nickname-field input {
  width: 100%;
  min-height: 44px;
  padding: 0 12px;
  border: 1px solid #b9b3a3;
  border-radius: 10px;
  background: #fff;
  color: var(--paper-ink);
  font-size: 16px;
  font-weight: 500;
}

.bb-receipt-empty {
  margin: 8px 0 16px;
  color: #5a655f;
}

.bb-lines {
  list-style: none;
  margin: 0 0 6px;
  padding: 0;
}
.bb-lines li {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
  padding: 12px 0;
  border-top: 1px dashed #aaa393;
}
.bb-line-name {
  display: grid;
  min-width: 0;
}
.bb-line-name small {
  color: #5a655f;
}
.bb-line-controls {
  display: flex;
  align-items: center;
  gap: 10px;
}
.bb-line-controls strong {
  min-width: 84px;
  text-align: right;
}

.bb-total {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  margin: 8px 0 16px;
  padding-top: 14px;
  border-top: 2px solid var(--paper-ink);
}
.bb-total span {
  font-weight: 600;
}
.bb-total strong {
  font-family: 'Bricolage Grotesque', 'Figtree', sans-serif;
  font-size: 26px;
}

.bb-primary {
  width: 100%;
  min-height: 52px;
  border: 0;
  border-radius: 14px;
  background: var(--paper-ink);
  color: var(--paper);
  font-weight: 700;
  font-size: 17px;
}
.bb-primary:disabled {
  opacity: 0.45;
}

/* Admin dashboard */
.bb-stats {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 10px;
  margin-bottom: 20px;
}
.bb-stat {
  display: grid;
  gap: 4px;
  padding: 14px 16px;
  background: var(--panel);
  border: 1px solid var(--line);
  border-radius: 12px;
}
.bb-stat span {
  color: var(--muted);
  font-size: 14px;
}
.bb-stat strong {
  font-family: 'Bricolage Grotesque', 'Figtree', sans-serif;
  font-size: 22px;
}
.bb-stat-main {
  grid-column: 1 / -1;
  background: var(--text);
  border-color: var(--text);
}
.bb-stat-main span {
  color: #c5d0cb;
}
.bb-stat-main strong {
  color: #fff;
  font-size: 30px;
}

.bb-filterbar {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
  margin-bottom: 12px;
}
.bb-filterbar h2 {
  font-size: 20px;
}
.bb-live-pill {
  padding: 4px 10px;
  border-radius: 999px;
  background: #d8f3e3;
  color: #14683a;
  font-size: 12px;
  font-weight: 700;
}

.bb-orders {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  gap: 12px;
}
.bb-order {
  display: grid;
  gap: 12px;
  padding: 16px;
  background: var(--panel);
  border: 1px solid var(--line);
  border-radius: 12px;
}
.bb-order.is-cancelled {
  opacity: 0.65;
  background: #f6f7f6;
}
.bb-order.is-cancelled .bb-order-lines,
.bb-order.is-cancelled .bb-order-total strong {
  text-decoration: line-through;
  color: var(--muted);
}

.bb-order-top {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 12px;
}
.bb-order-name {
  display: block;
  font-family: 'Bricolage Grotesque', 'Figtree', sans-serif;
  font-size: 22px;
  font-weight: 700;
}
.bb-order-time {
  color: var(--muted);
  font-size: 14px;
}
.bb-order-tags {
  display: flex;
  gap: 6px;
}
.bb-tag-modified {
  padding: 3px 10px;
  border-radius: 999px;
  font-size: 12px;
  font-weight: 700;
  background: #fff1d6;
  color: #8a5a00;
}
.bb-tag-cancelled {
  padding: 3px 10px;
  border-radius: 999px;
  font-size: 12px;
  font-weight: 700;
  background: #fde4e0;
  color: #8a1f12;
}

.bb-order-lines {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  gap: 6px;
}
.bb-order-lines li {
  display: flex;
  justify-content: space-between;
  gap: 12px;
}
.bb-order-lines li span:last-child {
  color: var(--muted);
  white-space: nowrap;
}

.bb-order-total {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  padding-top: 10px;
  border-top: 1px solid var(--line);
  font-weight: 600;
}
.bb-order-total strong {
  font-family: 'Bricolage Grotesque', 'Figtree', sans-serif;
  font-size: 20px;
}

.bb-admin-row {
  display: flex;
  gap: 8px;
}
.bb-btn-edit,
.bb-btn-cancel,
.bb-btn-save,
.bb-btn-ghost {
  flex: 1;
  min-height: 40px;
  padding: 0 12px;
  border-radius: 8px;
  font-weight: 600;
}
.bb-btn-edit {
  border: 1px solid var(--line);
  background: var(--panel-2);
  color: var(--text);
}
.bb-btn-cancel {
  border: 1px solid #f0b6ae;
  background: #fde4e0;
  color: #8a1f12;
}
.bb-btn-save {
  border: 0;
  background: var(--text);
  color: #fff;
}
.bb-btn-ghost {
  border: 1px solid var(--line);
  background: transparent;
  color: var(--muted);
}

/* Inline order editor */
.bb-editor {
  display: grid;
  gap: 12px;
  padding-top: 4px;
}
.bb-editor-lines {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  gap: 8px;
}
.bb-editor-lines li {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 8px;
  padding: 8px 10px;
  border: 1px solid var(--line);
  border-radius: 8px;
  background: var(--panel-2);
}
.bb-editor-item-meta {
  display: grid;
}
.bb-editor-item-meta small {
  color: var(--muted);
  font-size: 12px;
}
.bb-editor-qty {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}
.bb-editor-qty button {
  width: 32px;
  height: 32px;
  border: 1px solid var(--line);
  border-radius: 6px;
  background: #fff;
  color: var(--text);
  font-weight: 700;
}
.bb-editor-qty span {
  min-width: 20px;
  text-align: center;
  font-weight: 700;
}

.bb-add-select {
  display: grid;
  gap: 4px;
  font-size: 13px;
  font-weight: 600;
}
.bb-add-select select {
  min-height: 38px;
  padding: 0 10px;
  border: 1px solid var(--line);
  border-radius: 8px;
  background: #fff;
  color: var(--text);
}

/* QR modal */
.bb-modal-backdrop {
  position: fixed;
  inset: 0;
  z-index: 60;
  display: grid;
  place-items: center;
  padding: 16px;
  background: rgba(0, 0, 0, 0.55);
}
.bb-modal {
  width: 100%;
  max-width: 380px;
  padding: 20px;
  border-radius: 16px;
  background: var(--panel);
  color: var(--text);
  display: grid;
  gap: 14px;
}
.bb-modal-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
}
.bb-modal-copy {
  margin: 0;
  color: var(--muted);
  font-size: 14px;
}
.bb-qr-box {
  display: grid;
  place-items: center;
  padding: 12px;
  border-radius: 12px;
  background: #fff;
}
.bb-link-row {
  display: flex;
  gap: 8px;
}
.bb-link-row input {
  flex: 1;
  min-width: 0;
  min-height: 40px;
  padding: 0 10px;
  border: 1px solid var(--line);
  border-radius: 8px;
  background: var(--panel-2);
  color: var(--text);
}

/* Tablet and desktop */
@media (min-width: 900px) {
  .bb-app {
    padding: 0 32px 48px;
  }
  .bb-header {
    margin: 0 -32px 24px;
    padding: 16px 32px;
  }
  .bb-app.bb-customer {
    max-width: none;
  }

  .bb-customer-layout {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 380px;
    gap: 32px;
    align-items: start;
    max-width: 1080px;
    margin: 0 auto;
  }
  .bb-tabs {
    top: 79px;
    margin: 0 0 12px;
    padding: 10px 0;
  }

  .bb-receipt {
    position: sticky;
    top: 100px;
    left: auto;
    right: auto;
    bottom: auto;
    z-index: 1;
    transform: none;
    max-height: none;
    border-radius: 4px;
    padding-bottom: 0;
  }
  .bb-receipt-body {
    max-height: calc(100vh - 140px);
  }
  .bb-close {
    display: none;
  }
  .bb-cartbar,
  .bb-backdrop {
    display: none;
  }

  .bb-dashboard {
    max-width: 1180px;
    margin: 0 auto;
  }
  .bb-stats {
    grid-template-columns: 2fr 1fr 1fr;
  }
  .bb-stat-main {
    grid-column: auto;
  }
  .bb-orders {
    grid-template-columns: repeat(auto-fill, minmax(330px, 1fr));
    align-items: start;
  }
}

@media (prefers-reduced-motion: reduce) {
  .bb-receipt {
    transition: none;
  }
}
`