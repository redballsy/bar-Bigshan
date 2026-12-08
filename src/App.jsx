import { useEffect, useMemo, useState } from 'react';
import { supabase } from './supabaseClient';
import PlatformQrCode from './components/PlatformQrCode';

// "id" = valeur stockée dans menu_items.category (ne pas traduire), "label" = texte affiché
const CATEGORY_TABS = [
  { id: 'All', label: 'Tout' },
  { id: 'Drink', label: 'Boissons' },
  { id: 'Food', label: 'Plats' },
];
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

function categoryLabel(category) {
  const key = String(category || '').toLowerCase();
  if (key === 'drink') return 'Boisson';
  if (key === 'food') return 'Plat';
  return category || '';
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
  return order.customer_name || order.table_number || 'Client';
}

function isOrderCancelled(order) {
  return Boolean(order.is_cancelled) || order.status === 'cancelled';
}

const ADMIN_CODE_KEY = 'bar_bigshan_admin_code_v1';

function sortMenu(list) {
  return [...list].sort(
    (a, b) =>
      String(a.category || '').localeCompare(String(b.category || ''), 'fr') ||
      String(a.name || '').localeCompare(String(b.name || ''), 'fr')
  );
}

function categoryOptions(current) {
  const known = ['Drink', 'Food'];
  return (
    <>
      <option value="Drink">Boisson</option>
      <option value="Food">Plat</option>
      {current && !known.includes(current) && <option value={current}>{current}</option>}
    </>
  );
}

// Ligne de gestion d'un article du menu (admin)
function MenuAdminRow({ item, busy, onSave, onToggle, onDelete }) {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(item.name || '');
  const [category, setCategory] = useState(item.category || 'Drink');
  const [price, setPrice] = useState(String(item.price ?? ''));
  const [confirming, setConfirming] = useState(false);
  const [formError, setFormError] = useState('');
  const available = item.available !== false;

  function startEdit() {
    setName(item.name || '');
    setCategory(item.category || 'Drink');
    setPrice(String(item.price ?? ''));
    setFormError('');
    setConfirming(false);
    setEditing(true);
  }

  async function save(e) {
    e.preventDefault();
    const cleanName = name.trim();
    const cleanPrice = Math.round(Number(price));
    if (!cleanName) {
      setFormError('Le nom est obligatoire.');
      return;
    }
    if (price === '' || !Number.isFinite(cleanPrice) || cleanPrice < 0) {
      setFormError('Entrez un prix valide (0 ou plus).');
      return;
    }
    const ok = await onSave({
      id: item.id,
      name: cleanName,
      category,
      price: cleanPrice,
      available,
    });
    if (ok) setEditing(false);
  }

  if (editing) {
    return (
      <li className="bb-mrow">
        <form className="bb-mrow-form" onSubmit={save}>
          <label className="bb-add-select">
            <span>Nom</span>
            <input className="bb-code-input" type="text" value={name} onChange={(e) => setName(e.target.value)} />
          </label>
          <div className="bb-form-grid">
            <label className="bb-add-select">
              <span>Type</span>
              <select className="bb-code-input" value={category} onChange={(e) => setCategory(e.target.value)}>
                {categoryOptions(category)}
              </select>
            </label>
            <label className="bb-add-select">
              <span>Prix (FCFA)</span>
              <input
                className="bb-code-input"
                type="number"
                inputMode="numeric"
                min="0"
                step="1"
                value={price}
                onChange={(e) => setPrice(e.target.value)}
              />
            </label>
          </div>
          {formError && <p className="bb-form-error" role="alert">{formError}</p>}
          <div className="bb-admin-row">
            <button type="submit" className="bb-btn-save" disabled={busy}>
              {busy ? 'Enregistrement...' : 'Enregistrer'}
            </button>
            <button type="button" className="bb-btn-ghost" disabled={busy} onClick={() => setEditing(false)}>
              Annuler
            </button>
          </div>
        </form>
      </li>
    );
  }

  return (
    <li className={`bb-mrow ${available ? '' : 'is-off'}`}>
      <div className="bb-mrow-info">
        <strong>{item.name}</strong>
        <span className="bb-mrow-meta">
          {categoryLabel(item.category)} · {formatCurrency(item.price)}
          {!available && ' · Masqué pour les clients'}
        </span>
      </div>
      <div className="bb-mrow-actions">
        <button type="button" className="bb-btn-edit" disabled={busy} onClick={startEdit}>
          Modifier
        </button>
        <button type="button" className="bb-btn-ghost" disabled={busy} onClick={() => onToggle(item)}>
          {available ? 'Masquer' : 'Afficher'}
        </button>
        {confirming ? (
          <>
            <span className="bb-confirm-text">Supprimer ?</span>
            <button
              type="button"
              className="bb-btn-danger"
              disabled={busy}
              onClick={async () => {
                await onDelete(item);
                setConfirming(false);
              }}
            >
              Oui
            </button>
            <button type="button" className="bb-btn-ghost" onClick={() => setConfirming(false)}>
              Non
            </button>
          </>
        ) : (
          <button type="button" className="bb-btn-cancel" disabled={busy} onClick={() => setConfirming(true)}>
            Supprimer
          </button>
        )}
      </div>
    </li>
  );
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

  const [menuAll, setMenuAll] = useState([]); // tous les articles (admin)
  const menuItems = useMemo(
    () => menuAll.filter((m) => m.available !== false), // seulement les articles visibles par les clients
    [menuAll]
  );
  const [cart, setCart] = useState({}); // { [itemId]: { item, qty } }
  const [submitting, setSubmitting] = useState(false);
  const [orderNotice, setOrderNotice] = useState('');
  const [orders, setOrders] = useState([]);
  const [loadingMenu, setLoadingMenu] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');

  // État purement visuel
  const [category, setCategory] = useState('All');
  const [sheetOpen, setSheetOpen] = useState(false);
  const [qrModalOpen, setQrModalOpen] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);

  // Suppression de toutes les commandes (admin)
  const [purgeModalOpen, setPurgeModalOpen] = useState(false);
  const [purgeCode, setPurgeCode] = useState('');
  const [purging, setPurging] = useState(false);

  // Éditeur de commande (admin) : { [orderId]: { items: Array, saving: boolean } }
  const [editingOrders, setEditingOrders] = useState({});

  // Gestion du menu (admin)
  const [adminTab, setAdminTab] = useState('orders'); // 'orders' | 'menu'
  const [adminCode, setAdminCode] = useState(() => {
    try {
      return sessionStorage.getItem(ADMIN_CODE_KEY) || '';
    } catch {
      return '';
    }
  });
  const [codeInput, setCodeInput] = useState('');
  const [unlocking, setUnlocking] = useState(false);
  const [newItem, setNewItem] = useState({ name: '', category: 'Drink', price: '' });
  const [menuFormError, setMenuFormError] = useState('');
  const [menuBusyId, setMenuBusyId] = useState(null);

  const customerOrderUrl = useMemo(() => {
    if (typeof window === 'undefined') return '/';
    return `${window.location.origin}/`;
  }, []);

  const qrImageUrl = useMemo(() => {
    return `https://api.qrserver.com/v1/create-qr-code/?size=240x240&margin=12&data=${encodeURIComponent(
      customerOrderUrl
    )}`;
  }, [customerOrderUrl]);

  // Garde / et /admin synchronisés avec la navigation du navigateur
  useEffect(() => {
    const onPopState = () => setIsAdmin(getIsAdminPath());
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  // Fond de la page et langue du document
  useEffect(() => {
    document.body.style.background = isAdmin ? '#edf0ee' : '#0e2621';
    document.documentElement.lang = 'fr';
  }, [isAdmin]);

  // Sauvegarde le pseudo pour que le client retrouve ses commandes
  useEffect(() => {
    try {
      const trimmed = nickname.trim();
      if (trimmed) {
        localStorage.setItem(NICKNAME_STORAGE_KEY, trimmed);
      } else {
        localStorage.removeItem(NICKNAME_STORAGE_KEY);
      }
    } catch {
      // Stockage indisponible : on ignore
    }
  }, [nickname]);

  // Charge le menu
  useEffect(() => {
    async function loadMenu() {
      setLoadingMenu(true);
      const { data, error } = await supabase
        .from('menu_items')
        .select('*')
        .order('category', { ascending: true })
        .order('name', { ascending: true });

      if (error) {
        setErrorMsg(`Erreur du menu : ${error.message}`);
      } else {
        setMenuAll(data || []);
      }
      setLoadingMenu(false);
    }
    loadMenu();
  }, []);

  // Menu en direct : les changements de l'admin apparaissent chez les clients sans recharger
  useEffect(() => {
    const channel = supabase
      .channel('menu-live-sync')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'menu_items' },
        (payload) => {
          if (payload.eventType === 'INSERT') {
            setMenuAll((prev) =>
              prev.some((m) => String(m.id) === String(payload.new.id))
                ? prev
                : sortMenu([...prev, payload.new])
            );
          } else if (payload.eventType === 'UPDATE') {
            setMenuAll((prev) => {
              const exists = prev.some((m) => String(m.id) === String(payload.new.id));
              return sortMenu(
                exists
                  ? prev.map((m) => (String(m.id) === String(payload.new.id) ? payload.new : m))
                  : [...prev, payload.new]
              );
            });
          } else if (payload.eventType === 'DELETE') {
            setMenuAll((prev) => prev.filter((m) => String(m.id) !== String(payload.old.id)));
          }
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, []);

  // Charge les commandes + abonnement Supabase Realtime
  useEffect(() => {
    async function loadOrders() {
      const { data, error } = await supabase
        .from('orders')
        .select('*')
        .order('created_at', { ascending: false });

      if (error) {
        setErrorMsg(`Erreur des commandes : ${error.message}`);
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

  // Si l'admin change un prix ou retire un article, le ticket du client se met à jour
  useEffect(() => {
    if (loadingMenu) return;
    let changed = false;
    const next = {};
    Object.values(cart).forEach(({ item, qty }) => {
      const fresh = menuAll.find((m) => String(m.id) === String(item.id));
      if (!fresh || fresh.available === false) {
        changed = true;
        return;
      }
      if (Number(fresh.price) !== Number(item.price) || fresh.name !== item.name) {
        changed = true;
      }
      next[item.id] = { item: fresh, qty };
    });
    if (changed) {
      setCart(next);
      setOrderNotice('Le menu a changé : votre ticket a été mis à jour.');
    }
  }, [menuAll, cart, loadingMenu]);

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

  // Commandes du client actuel (selon son pseudo)
  const myOrders = useMemo(() => {
    const key = normalizeNickname(nickname);
    if (!key) return [];
    return orders.filter(
      (o) => normalizeNickname(getCustomerOrderName(o)) === key
    );
  }, [orders, nickname]);

  // Commandes actives (non annulées) et total pour l'admin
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
      setErrorMsg('Entrez votre pseudo avant de passer commande.');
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
          table_number: cleanName, // compatibilité avec l'ancien schéma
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
      setErrorMsg(`Impossible d'envoyer la commande : ${error.message}`);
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
      `Commande envoyée pour ${cleanName} (${formatCurrency(runningTotal)}). Vous pouvez suivre les mises à jour ci-dessous.`
    );
  }

  // Admin : ouvre l'éditeur d'une commande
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
      setErrorMsg(`Impossible de modifier la commande : ${error.message}`);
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

  // Admin : annule la commande (elle apparaît barrée chez le client)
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
      setErrorMsg(`Impossible d'annuler la commande : ${error.message}`);
      return;
    }

    if (data) {
      setOrders((prev) => prev.map((o) => (o.id === data.id ? data : o)));
    }
  }

  // Admin : télécharge toutes les commandes en CSV (à garder avant de tout supprimer)
  function downloadOrdersCsv() {
    const esc = (value) => `"${String(value ?? '').replace(/"/g, '""')}"`;
    const header = ['Date', 'Pseudo', 'Articles', 'Total (FCFA)', 'Statut'];
    const rows = orders.map((o) => [
      o.created_at ? new Date(o.created_at).toLocaleString('fr-FR') : '',
      getCustomerOrderName(o),
      (o.items || []).map((l) => `${l.qty}x ${l.name}`).join(' | '),
      Number(o.total || 0),
      isOrderCancelled(o) ? 'Annulée' : o.is_modified ? 'Modifiée' : 'Active',
    ]);
    const csv =
      '\uFEFF' +
      [header, ...rows].map((row) => row.map(esc).join(';')).join('\r\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `commandes-bar-bigshan-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }

  function closePurgeModal() {
    if (purging) return;
    setPurgeModalOpen(false);
    setPurgeCode('');
  }

  // Admin : supprime TOUTES les commandes via la fonction SQL protégée par un code
  async function purgeAllOrders(e) {
    e.preventDefault();
    if (!purgeCode.trim()) return;

    setPurging(true);
    setErrorMsg('');

    const { data, error } = await supabase.rpc('delete_all_orders', {
      p_code: purgeCode.trim(),
    });

    setPurging(false);

    if (error) {
      setErrorMsg(
        /code incorrect/i.test(error.message)
          ? 'Code administrateur incorrect. Aucune commande n’a été supprimée.'
          : `Impossible de supprimer les commandes : ${error.message}`
      );
      return;
    }

    setOrders([]);
    setEditingOrders({});
    setPurgeModalOpen(false);
    setPurgeCode('');
    setOrderNotice(
      `${Number(data || 0)} commande(s) supprimée(s) de la base de données.`
    );
  }

  /* ----- Gestion du menu (admin) ----- */

  function lockAdmin() {
    setAdminCode('');
    try {
      sessionStorage.removeItem(ADMIN_CODE_KEY);
    } catch {
      // ignore
    }
  }

  function describeAdminError(error, fallback) {
    const msg = String(error?.message || '');
    if (/code incorrect/i.test(msg)) {
      lockAdmin();
      return 'Code administrateur incorrect. Entrez-le à nouveau.';
    }
    if (/could not find the function|schema cache/i.test(msg)) {
      return 'La fonction SQL du menu est absente dans Supabase. Exécutez le SQL fourni.';
    }
    return `${fallback} : ${msg}`;
  }

  async function unlockAdmin(e) {
    e.preventDefault();
    const code = codeInput.trim();
    if (!code) return;
    setUnlocking(true);
    setErrorMsg('');
    const { data, error } = await supabase.rpc('check_admin_code', { p_code: code });
    setUnlocking(false);

    if (error) {
      setErrorMsg(describeAdminError(error, 'Impossible de vérifier le code'));
      return;
    }
    if (data !== true) {
      setErrorMsg('Code administrateur incorrect.');
      return;
    }
    setAdminCode(code);
    setCodeInput('');
    try {
      sessionStorage.setItem(ADMIN_CODE_KEY, code);
    } catch {
      // ignore
    }
  }

  // Ajoute (id = null) ou modifie un article
  async function saveMenuItem({ id, name, category, price, available }) {
    setMenuBusyId(id ?? 'new');
    setErrorMsg('');
    const { data, error } = await supabase.rpc('admin_save_menu_item', {
      p_code: adminCode,
      p_id: id == null ? null : String(id),
      p_name: name,
      p_category: category,
      p_price: price,
      p_available: available,
    });
    setMenuBusyId(null);

    if (error) {
      setErrorMsg(describeAdminError(error, 'Impossible d’enregistrer l’article'));
      return false;
    }
    if (data) {
      setMenuAll((prev) => {
        const exists = prev.some((m) => String(m.id) === String(data.id));
        return sortMenu(
          exists
            ? prev.map((m) => (String(m.id) === String(data.id) ? data : m))
            : [...prev, data]
        );
      });
    }
    if (id != null) setOrderNotice(`« ${name} » a été mis à jour.`);
    return true;
  }

  async function handleAddMenuItem(e) {
    e.preventDefault();
    const name = newItem.name.trim();
    const price = Math.round(Number(newItem.price));
    if (!name) {
      setMenuFormError('Entrez le nom de l’article.');
      return;
    }
    if (newItem.price === '' || !Number.isFinite(price) || price < 0) {
      setMenuFormError('Entrez un prix valide (0 ou plus).');
      return;
    }
    setMenuFormError('');
    const ok = await saveMenuItem({
      id: null,
      name,
      category: newItem.category,
      price,
      available: true,
    });
    if (ok) {
      setNewItem((prev) => ({ ...prev, name: '', price: '' }));
      setOrderNotice(`« ${name} » a été ajouté au menu. Les clients le voient tout de suite.`);
    }
  }

  function toggleMenuItem(item) {
    return saveMenuItem({
      id: item.id,
      name: item.name,
      category: item.category,
      price: Number(item.price),
      available: item.available === false,
    });
  }

  async function deleteMenuItem(item) {
    setMenuBusyId(item.id);
    setErrorMsg('');
    const { error } = await supabase.rpc('admin_delete_menu_item', {
      p_code: adminCode,
      p_id: String(item.id),
    });
    setMenuBusyId(null);

    if (error) {
      setErrorMsg(describeAdminError(error, 'Impossible de supprimer l’article'));
      return;
    }
    setMenuAll((prev) => prev.filter((m) => String(m.id) !== String(item.id)));
    setOrderNotice(`« ${item.name} » a été supprimé du menu. Les anciennes commandes ne changent pas.`);
  }

  async function copyCustomerLink() {
    try {
      await navigator.clipboard.writeText(customerOrderUrl);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      setErrorMsg('Impossible de copier le lien automatiquement. Copiez-le directement depuis la case.');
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
              ? 'Comptoir (/admin)'
              : nickname.trim()
                ? `Commande au nom de ${nickname.trim()}`
                : 'Entrez votre pseudo pour commander'}
          </p>
        </div>

        {isAdmin && (
          <div className="bb-admin-actions">
            <button
              type="button"
              className="bb-qr-btn"
              onClick={() => setQrModalOpen(true)}
            >
              QR &amp; lien
            </button>
            <button
              type="button"
              className="bb-qr-btn is-danger"
              onClick={() => setPurgeModalOpen(true)}
            >
              Vider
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
            aria-label="Fermer l’erreur"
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
            aria-label="Fermer le message"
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

            <div className="bb-tabs" role="tablist" aria-label="Catégories du menu">
              {CATEGORY_TABS.map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={category === tab.id}
                  className={category === tab.id ? 'is-active' : ''}
                  onClick={() => setCategory(tab.id)}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {loadingMenu ? (
              <p className="bb-empty">Chargement du menu...</p>
            ) : menuItems.length === 0 ? (
              <p className="bb-empty">
                Aucun article au menu. Ajoutez des articles dans la table Supabase <code>menu_items</code>.
              </p>
            ) : visibleMenu.length === 0 ? (
              <p className="bb-empty">
                Rien de disponible dans cette catégorie pour le moment.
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
                        <span className="bb-item-cat">{categoryLabel(item.category)}</span>
                        <span className="bb-item-price">
                          {formatCurrency(item.price)}
                        </span>
                      </div>
                      {qty === 0 ? (
                        <button
                          type="button"
                          className="bb-add"
                          onClick={() => addItem(item)}
                          aria-label={`Ajouter ${item.name}`}
                        >
                          Ajouter
                        </button>
                      ) : (
                        <div className="bb-stepper">
                          <button
                            type="button"
                            onClick={() => updateQty(item.id, -1)}
                            aria-label={`Retirer un ${item.name}`}
                          >
                            −
                          </button>
                          <span aria-live="polite">{qty}</span>
                          <button
                            type="button"
                            onClick={() => updateQty(item.id, 1)}
                            aria-label={`Ajouter un autre ${item.name}`}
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

            {/* Commandes du client (selon son pseudo), mises à jour en direct */}
            <section className="bb-my-orders" aria-label="Vos commandes">
              <div className="bb-my-orders-head">
                <h2>Vos commandes</h2>
                {nickname.trim() && (
                  <span>pour {nickname.trim()}</span>
                )}
              </div>

              {!nickname.trim() ? (
                <>
                  <p className="bb-empty">
                    Entrez votre pseudo dans votre ticket pour voir et suivre vos commandes ici.
                  </p>
                  <PlatformQrCode />
                </>
              ) : myOrders.length === 0 ? (
                <p className="bb-empty">
                  Aucune commande pour le moment au nom de <strong>{nickname.trim()}</strong>.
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
                            <strong>Commande n°{String(order.id).slice(0, 6)}</strong>
                            <span className="bb-client-order-time">
                              {formatTime(order.created_at)}
                            </span>
                          </div>

                          {cancelled ? (
                            <span className="bb-client-tag is-barred">
                              Barrée / Annulée
                            </span>
                          ) : modified ? (
                            <span className="bb-client-tag is-edited">
                              Modifiée par le comptoir
                            </span>
                          ) : (
                            <span className="bb-client-tag">Envoyée</span>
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
                              Articles précédents :{' '}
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
              aria-label="Fermer le ticket"
              onClick={() => setSheetOpen(false)}
            />
          )}

          <aside
            className={`bb-receipt ${sheetOpen ? 'is-open' : ''}`}
            aria-label="Votre commande"
          >
            <div className="bb-receipt-body">
              <div className="bb-receipt-head">
                <h2>Votre ticket</h2>
                <button
                  type="button"
                  className="bb-close"
                  onClick={() => setSheetOpen(false)}
                  aria-label="Fermer le ticket"
                >
                  ×
                </button>
              </div>

              <form onSubmit={submitOrder}>
                <label className="bb-nickname-field">
                  <span>Votre pseudo</span>
                  <input
                    type="text"
                    placeholder="ex. Kouassi, Moussa, Awa"
                    value={nickname}
                    onChange={(e) => setNickname(e.target.value)}
                    required
                  />
                </label>

                {cartList.length === 0 ? (
                  <p className="bb-receipt-empty">
                    Appuyez sur Ajouter sur une boisson ou un plat : il apparaît ici avec son prix.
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
                              aria-label={`Retirer un ${item.name}`}
                            >
                              −
                            </button>
                            <span>{qty}</span>
                            <button
                              type="button"
                              onClick={() => updateQty(item.id, 1)}
                              aria-label={`Ajouter un autre ${item.name}`}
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
                  {submitting ? 'Envoi de la commande...' : 'Passer la commande'}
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
              <span className="bb-cartbar-label">Voir ma commande</span>
              <strong>{formatCurrency(runningTotal)}</strong>
            </button>
          )}
        </main>
      ) : (
        <main className="bb-dashboard">
          <div className="bb-admin-tabs" role="tablist" aria-label="Sections de l’admin">
            <button
              type="button"
              role="tab"
              aria-selected={adminTab === 'orders'}
              className={adminTab === 'orders' ? 'is-active' : ''}
              onClick={() => setAdminTab('orders')}
            >
              Commandes
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={adminTab === 'menu'}
              className={adminTab === 'menu' ? 'is-active' : ''}
              onClick={() => setAdminTab('menu')}
            >
              Menu
            </button>
          </div>

          {adminTab === 'menu' ? (
            <section className="bb-menu-admin" aria-label="Gestion du menu">
              {!adminCode ? (
                <form className="bb-unlock" onSubmit={unlockAdmin}>
                  <h2>Gérer le menu</h2>
                  <p className="bb-modal-copy">
                    Entrez le code administrateur pour ajouter des articles ou changer les prix.
                  </p>
                  <label className="bb-add-select">
                    <span>Code administrateur</span>
                    <input
                      className="bb-code-input"
                      type="password"
                      value={codeInput}
                      onChange={(e) => setCodeInput(e.target.value)}
                      autoComplete="off"
                    />
                  </label>
                  <button
                    type="submit"
                    className="bb-btn-save bb-btn-full"
                    disabled={unlocking || !codeInput.trim()}
                  >
                    {unlocking ? 'Vérification...' : 'Déverrouiller'}
                  </button>
                </form>
              ) : (
                <>
                  <form className="bb-menu-form" onSubmit={handleAddMenuItem}>
                    <h2>Ajouter un article</h2>
                    <label className="bb-add-select">
                      <span>Nom</span>
                      <input
                        className="bb-code-input"
                        type="text"
                        placeholder="ex. Mojito, Brochettes, Bière 65cl"
                        value={newItem.name}
                        onChange={(e) => setNewItem((prev) => ({ ...prev, name: e.target.value }))}
                      />
                    </label>
                    <div className="bb-form-grid">
                      <label className="bb-add-select">
                        <span>Type</span>
                        <select
                          className="bb-code-input"
                          value={newItem.category}
                          onChange={(e) => setNewItem((prev) => ({ ...prev, category: e.target.value }))}
                        >
                          {categoryOptions(newItem.category)}
                        </select>
                      </label>
                      <label className="bb-add-select">
                        <span>Prix (FCFA)</span>
                        <input
                          className="bb-code-input"
                          type="number"
                          inputMode="numeric"
                          min="0"
                          step="1"
                          placeholder="ex. 1500"
                          value={newItem.price}
                          onChange={(e) => setNewItem((prev) => ({ ...prev, price: e.target.value }))}
                        />
                      </label>
                    </div>
                    {menuFormError && (
                      <p className="bb-form-error" role="alert">
                        {menuFormError}
                      </p>
                    )}
                    <button type="submit" className="bb-btn-save bb-btn-full" disabled={menuBusyId === 'new'}>
                      {menuBusyId === 'new' ? 'Ajout...' : 'Ajouter au menu'}
                    </button>
                  </form>

                  <div className="bb-filterbar">
                    <h2>Articles du menu ({menuAll.length})</h2>
                    <button type="button" className="bb-btn-ghost bb-btn-auto" onClick={lockAdmin}>
                      Verrouiller
                    </button>
                  </div>

                  {menuAll.length === 0 ? (
                    <p className="bb-empty">Aucun article pour le moment. Ajoutez le premier ci-dessus.</p>
                  ) : (
                    <ul className="bb-mlist">
                      {menuAll.map((item) => (
                        <MenuAdminRow
                          key={item.id}
                          item={item}
                          busy={menuBusyId === item.id}
                          onSave={saveMenuItem}
                          onToggle={toggleMenuItem}
                          onDelete={deleteMenuItem}
                        />
                      ))}
                    </ul>
                  )}
                </>
              )}
            </section>
          ) : (
            <>
          <section className="bb-stats" aria-label="Résumé des commandes">
            <div className="bb-stat bb-stat-main">
              <span>Total actif</span>
              <strong>{formatCurrency(activeTotal)}</strong>
            </div>
            <div className="bb-stat">
              <span>Commandes actives</span>
              <strong>{activeOrders.length}</strong>
            </div>
            <div className="bb-stat">
              <span>Annulées / barrées</span>
              <strong>{cancelledCount}</strong>
            </div>
          </section>

          <div className="bb-filterbar">
            <h2>Commandes reçues</h2>
            <span className="bb-live-pill">Synchro en direct</span>
          </div>

          {orders.length === 0 ? (
            <p className="bb-empty">
              Aucune commande pour le moment. Partagez le lien client ou le QR code pour recevoir des commandes.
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
                          <span className="bb-tag-modified">Modifiée</span>
                        )}
                        {cancelled && (
                          <span className="bb-tag-cancelled">Annulée</span>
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
                              Modifier la commande
                            </button>
                            <button
                              type="button"
                              className="bb-btn-cancel"
                              onClick={() => cancelOrderByAdmin(order)}
                            >
                              Annuler la commande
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
                                <small>{formatCurrency(line.price)} l’unité</small>
                              </div>
                              <div className="bb-editor-qty">
                                <button
                                  type="button"
                                  onClick={() =>
                                    adjustDraftItemQty(order.id, idx, -1)
                                  }
                                  aria-label={`Diminuer ${line.name}`}
                                >
                                  −
                                </button>
                                <span>{line.qty}</span>
                                <button
                                  type="button"
                                  onClick={() =>
                                    adjustDraftItemQty(order.id, idx, 1)
                                  }
                                  aria-label={`Augmenter ${line.name}`}
                                >
                                  +
                                </button>
                              </div>
                            </li>
                          ))}
                        </ul>

                        {menuItems.length > 0 && (
                          <label className="bb-add-select">
                            <span>Ajouter un article du menu</span>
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
                                Choisir un article à ajouter...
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
                          <span>Nouveau total</span>
                          <strong>{formatCurrency(draftTotal)}</strong>
                        </div>

                        <div className="bb-admin-row">
                          <button
                            type="button"
                            className="bb-btn-save"
                            disabled={draft.saving}
                            onClick={() => saveModifiedOrder(order)}
                          >
                            {draft.saving ? 'Enregistrement...' : 'Enregistrer'}
                          </button>
                          <button
                            type="button"
                            className="bb-btn-ghost"
                            disabled={draft.saving}
                            onClick={() => cancelEditingOrder(order.id)}
                          >
                            Garder l’original
                          </button>
                        </div>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}

            </>
          )}

          {qrModalOpen && (
            <div
              className="bb-modal-backdrop"
              role="dialog"
              aria-modal="true"
              aria-label="QR code et lien client"
              onClick={(e) => {
                if (e.target === e.currentTarget) setQrModalOpen(false);
              }}
            >
              <div className="bb-modal">
                <div className="bb-modal-head">
                  <h2>QR code de commande</h2>
                  <button
                    type="button"
                    className="bb-close"
                    onClick={() => setQrModalOpen(false)}
                    aria-label="Fermer"
                  >
                    ×
                  </button>
                </div>

                <p className="bb-modal-copy">
                  Les clients qui scannent ce QR code ou ouvrent le lien arrivent directement
                  sur le menu et saisissent leur pseudo.
                </p>

                <div className="bb-qr-box">
                  <img
                    src={qrImageUrl}
                    alt={`QR code pour ${customerOrderUrl}`}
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
                    {copiedLink ? 'Copié !' : 'Copier le lien'}
                  </button>
                </div>
              </div>
            </div>
          )}

          {purgeModalOpen && (
            <div
              className="bb-modal-backdrop"
              role="dialog"
              aria-modal="true"
              aria-label="Supprimer toutes les commandes"
              onClick={(e) => {
                if (e.target === e.currentTarget) closePurgeModal();
              }}
            >
              <form className="bb-modal" onSubmit={purgeAllOrders}>
                <div className="bb-modal-head">
                  <h2>Supprimer toutes les commandes</h2>
                  <button
                    type="button"
                    className="bb-close"
                    onClick={closePurgeModal}
                    aria-label="Fermer"
                  >
                    ×
                  </button>
                </div>

                <p className="bb-modal-copy">
                  Cette action supprime <strong>définitivement</strong> les{' '}
                  {orders.length} commande(s) de la base de données (actives et
                  annulées). Les totaux repartent à zéro. Impossible de revenir
                  en arrière.
                </p>

                <button
                  type="button"
                  className="bb-btn-ghost bb-btn-full"
                  onClick={downloadOrdersCsv}
                  disabled={orders.length === 0}
                >
                  Télécharger les commandes (CSV) avant
                </button>

                <label className="bb-add-select">
                  <span>Code administrateur</span>
                  <input
                    className="bb-code-input"
                    type="password"
                    value={purgeCode}
                    onChange={(e) => setPurgeCode(e.target.value)}
                    autoComplete="off"
                    placeholder="Code défini dans Supabase"
                  />
                </label>

                <div className="bb-admin-row">
                  <button
                    type="button"
                    className="bb-btn-ghost"
                    onClick={closePurgeModal}
                    disabled={purging}
                  >
                    Annuler
                  </button>
                  <button
                    type="submit"
                    className="bb-btn-danger"
                    disabled={purging || !purgeCode.trim() || orders.length === 0}
                  >
                    {purging ? 'Suppression...' : 'Tout supprimer'}
                  </button>
                </div>
              </form>
            </div>
          )}
        </main>
      )}
    </div>
  );
}

const CSS = `
@import url('https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:wght@500;700&family=Figtree:wght@400;500;600&display=swap');

.bb-app { --bg: #0e2621; --panel: #153630; --panel-2: #1c443c; --line: rgba(241, 234, 219, 0.14); --text: #f1eadb; --muted: #9db3aa; --accent: #d8a24a; --accent-ink: #2a1d05; --paper: #f1eadb; --paper-ink: #1d2a25; --danger-bg: #5a1f1a; --danger-text: #ffd9d3; --ok-bg: #1f5a3b; --ok-text: #d9f6e4;
  min-height: 100vh; background: var(--bg); color: var(--text); font-family: 'Figtree', system-ui, -apple-system, 'Segoe UI', sans-serif; font-size: 16px; line-height: 1.45; padding: 0 16px 120px; box-sizing: border-box; }
.bb-app.bb-admin { --bg: #edf0ee; --panel: #ffffff; --panel-2: #f4f6f5; --line: #d9dfdc; --text: #17231f; --muted: #5e6d67; --accent: #8a5a00; --accent-ink: #ffffff; --danger-bg: #fde4e0; --danger-text: #8a1f12; --ok-bg: #d8f3e3; --ok-text: #14683a; padding-bottom: 48px; }
.bb-app *, .bb-app *::before, .bb-app *::after { box-sizing: border-box; }
.bb-app h1, .bb-app h2 { font-family: 'Bricolage Grotesque', 'Figtree', system-ui, sans-serif; margin: 0; }
.bb-app button { font-family: inherit; font-size: inherit; cursor: pointer; }
.bb-app button:disabled { cursor: not-allowed; }
.bb-app :focus-visible { outline: 3px solid var(--accent); outline-offset: 2px; }
.bb-sr-only { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0, 0, 0, 0); white-space: nowrap; border: 0; }

/* En-tête */
.bb-header { position: sticky; top: 0; z-index: 20; display: flex; justify-content: space-between; align-items: center; gap: 12px; margin: 0 -16px 16px; padding: 14px 16px; background: var(--bg); border-bottom: 1px solid var(--line); }
.bb-brand h1 { font-size: 22px; font-weight: 700; letter-spacing: -0.01em; }
.bb-brand p { margin: 2px 0 0; color: var(--muted); font-size: 14px; }
.bb-admin-actions { display: flex; gap: 8px; }
.bb-qr-btn { min-height: 40px; padding: 0 16px; border: 1px solid var(--line); border-radius: 999px; background: var(--panel); color: var(--text); font-weight: 600; }
.bb-qr-btn.is-danger { border-color: #f0b6ae; background: #fde4e0; color: #8a1f12; }

/* Alertes */
.bb-alert { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; margin-bottom: 14px; padding: 12px 14px; border-radius: 10px; font-weight: 500; }
.bb-alert button { border: 0; background: transparent; color: inherit; font-size: 22px; line-height: 1; padding: 0 4px; }
.bb-alert-error { background: var(--danger-bg); color: var(--danger-text); }
.bb-alert-ok { background: var(--ok-bg); color: var(--ok-text); }
.bb-empty { color: var(--muted); padding: 18px 4px; margin: 0; }
.bb-empty code { background: var(--panel); padding: 2px 6px; border-radius: 4px; }

/* Onglets de catégories */
.bb-tabs { position: sticky; top: 71px; z-index: 10; display: flex; gap: 8px; margin: 0 -16px 12px; padding: 10px 16px; background: var(--bg); overflow-x: auto; }
.bb-tabs button { flex: 0 0 auto; min-height: 42px; padding: 0 22px; border: 1px solid var(--line); border-radius: 999px; background: transparent; color: var(--muted); font-weight: 600; }
.bb-tabs button.is-active { background: var(--text); color: var(--bg); border-color: var(--text); }

/* Articles du menu */
.bb-items { list-style: none; margin: 0; padding: 0; display: grid; gap: 10px; }
.bb-item { display: flex; justify-content: space-between; align-items: center; gap: 12px; padding: 14px 16px; background: var(--panel); border: 1px solid var(--line); border-radius: 14px; }
.bb-item.in-cart { border-color: var(--accent); }
.bb-item-info { display: grid; gap: 2px; min-width: 0; }
.bb-item-info strong { font-size: 17px; font-weight: 600; }
.bb-item-cat { color: var(--muted); font-size: 13px; }
.bb-item-price { color: var(--accent); font-weight: 600; }
.bb-add { min-height: 44px; min-width: 76px; padding: 0 18px; border: 1px solid var(--accent); border-radius: 999px; background: transparent; color: var(--accent); font-weight: 600; }
.bb-add:active { background: var(--accent); color: var(--accent-ink); }
.bb-stepper { display: inline-flex; align-items: center; background: var(--accent); color: var(--accent-ink); border-radius: 999px; }
.bb-stepper button { width: 44px; height: 44px; border: 0; background: transparent; color: inherit; font-size: 22px; font-weight: 600; border-radius: 999px; }
.bb-stepper span { min-width: 22px; text-align: center; font-weight: 700; }
.bb-stepper-sm button { width: 36px; height: 36px; font-size: 18px; }

/* Commandes du client en direct */
.bb-my-orders { margin-top: 28px; padding-top: 20px; border-top: 1px solid var(--line); }
.bb-my-orders-head { display: flex; justify-content: space-between; align-items: baseline; gap: 12px; margin-bottom: 12px; }
.bb-my-orders-head h2 { font-size: 20px; }
.bb-my-orders-head span { color: var(--muted); font-size: 14px; }
.bb-client-order-list { list-style: none; margin: 0; padding: 0; display: grid; gap: 12px; }
.bb-client-order { display: grid; gap: 10px; padding: 14px 16px; background: var(--panel); border: 1px solid var(--line); border-radius: 14px; }
.bb-client-order.is-modified { border-color: var(--accent); }
.bb-client-order.is-cancelled { opacity: 0.72; border-color: rgba(255, 138, 122, 0.45); background: #1a2623; }
.bb-client-order.is-cancelled .bb-client-lines, .bb-client-order.is-cancelled .bb-client-total strong { text-decoration: line-through; color: var(--muted); }
.bb-client-order-top { display: flex; justify-content: space-between; align-items: center; gap: 10px; }
.bb-client-order-time { margin-left: 8px; color: var(--muted); font-size: 13px; }
.bb-client-tag { padding: 3px 10px; border-radius: 999px; font-size: 12px; font-weight: 700; background: rgba(241, 234, 219, 0.12); color: var(--text); }
.bb-client-tag.is-edited { background: rgba(216, 162, 74, 0.2); color: var(--accent); }
.bb-client-tag.is-barred { background: rgba(214, 79, 64, 0.22); color: #ffb4aa; }
.bb-client-lines { list-style: none; margin: 0; padding: 0; display: grid; gap: 5px; }
.bb-client-lines li { display: flex; justify-content: space-between; gap: 12px; font-size: 15px; }
.bb-prev-note { padding: 8px 10px; border-radius: 8px; background: rgba(216, 162, 74, 0.1); color: var(--muted); }
.bb-client-total { display: flex; justify-content: space-between; align-items: baseline; padding-top: 8px; border-top: 1px solid var(--line); }
.bb-client-total-vals { display: flex; align-items: baseline; gap: 8px; }
.bb-old-total { color: var(--muted); font-size: 14px; }
.bb-client-total strong { font-family: 'Bricolage Grotesque', 'Figtree', sans-serif; font-size: 18px; }

/* Barre panier collée en bas (mobile) */
.bb-cartbar { position: fixed; left: 12px; right: 12px; z-index: 30; bottom: calc(12px + env(safe-area-inset-bottom, 0px)); display: flex; align-items: center; gap: 12px; min-height: 58px; padding: 0 18px 0 12px; border: 0; border-radius: 16px; background: var(--accent); color: var(--accent-ink); box-shadow: 0 10px 30px rgba(0, 0, 0, 0.45); text-align: left; }
.bb-cartbar-count { display: grid; place-items: center; min-width: 34px; height: 34px; padding: 0 8px; border-radius: 10px; background: var(--accent-ink); color: var(--accent); font-weight: 700; }
.bb-cartbar-label { flex: 1; font-weight: 600; }
.bb-cartbar strong { font-family: 'Bricolage Grotesque', 'Figtree', sans-serif; font-size: 17px; }

/* Ticket (tiroir sur mobile, panneau sur ordinateur) */
.bb-backdrop { position: fixed; inset: 0; z-index: 40; border: 0; background: rgba(0, 0, 0, 0.55); }
.bb-receipt { position: fixed; left: 0; right: 0; bottom: 0; z-index: 50; transform: translateY(110%); transition: transform 0.25s ease; max-height: 88vh; background: var(--paper); color: var(--paper-ink); border-radius: 18px 18px 0 0; padding-bottom: env(safe-area-inset-bottom, 0px); }
.bb-receipt.is-open { transform: translateY(0); }
.bb-receipt-body { max-height: 88vh; overflow-y: auto; padding: 18px 20px 24px; }
.bb-receipt-head { display: flex; justify-content: space-between; align-items: center; margin-bottom: 12px; }
.bb-receipt-head h2 { font-size: 22px; }
.bb-close { width: 40px; height: 40px; border: 0; border-radius: 50%; background: rgba(29, 42, 37, 0.1); color: var(--paper-ink); font-size: 24px; line-height: 1; }
.bb-nickname-field { display: grid; gap: 6px; margin-bottom: 14px; font-weight: 600; }
.bb-nickname-field input { width: 100%; min-height: 44px; padding: 0 12px; border: 1px solid #b9b3a3; border-radius: 10px; background: #fff; color: var(--paper-ink); font-size: 16px; font-weight: 500; }
.bb-receipt-empty { margin: 8px 0 16px; color: #5a655f; }
.bb-lines { list-style: none; margin: 0 0 6px; padding: 0; }
.bb-lines li { display: flex; justify-content: space-between; align-items: center; gap: 12px; padding: 12px 0; border-top: 1px dashed #aaa393; }
.bb-line-name { display: grid; min-width: 0; }
.bb-line-name small { color: #5a655f; }
.bb-line-controls { display: flex; align-items: center; gap: 10px; }
.bb-line-controls strong { min-width: 84px; text-align: right; }
.bb-total { display: flex; justify-content: space-between; align-items: baseline; margin: 8px 0 16px; padding-top: 14px; border-top: 2px solid var(--paper-ink); }
.bb-total span { font-weight: 600; }
.bb-total strong { font-family: 'Bricolage Grotesque', 'Figtree', sans-serif; font-size: 26px; }
.bb-primary { width: 100%; min-height: 52px; border: 0; border-radius: 14px; background: var(--paper-ink); color: var(--paper); font-weight: 700; font-size: 17px; }
.bb-primary:disabled { opacity: 0.45; }

/* Tableau de bord admin */
.bb-stats { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin-bottom: 20px; }
.bb-stat { display: grid; gap: 4px; padding: 14px 16px; background: var(--panel); border: 1px solid var(--line); border-radius: 12px; }
.bb-stat span { color: var(--muted); font-size: 14px; }
.bb-stat strong { font-family: 'Bricolage Grotesque', 'Figtree', sans-serif; font-size: 22px; }
.bb-stat-main { grid-column: 1 / -1; background: var(--text); border-color: var(--text); }
.bb-stat-main span { color: #c5d0cb; }
.bb-stat-main strong { color: #fff; font-size: 30px; }
.bb-filterbar { display: flex; justify-content: space-between; align-items: center; gap: 12px; margin-bottom: 12px; }
.bb-filterbar h2 { font-size: 20px; }
.bb-live-pill { padding: 4px 10px; border-radius: 999px; background: #d8f3e3; color: #14683a; font-size: 12px; font-weight: 700; }
.bb-orders { list-style: none; margin: 0; padding: 0; display: grid; gap: 12px; }
.bb-order { display: grid; gap: 12px; padding: 16px; background: var(--panel); border: 1px solid var(--line); border-radius: 12px; }
.bb-order.is-cancelled { opacity: 0.65; background: #f6f7f6; }
.bb-order.is-cancelled .bb-order-lines, .bb-order.is-cancelled .bb-order-total strong { text-decoration: line-through; color: var(--muted); }
.bb-order-top { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; }
.bb-order-name { display: block; font-family: 'Bricolage Grotesque', 'Figtree', sans-serif; font-size: 22px; font-weight: 700; }
.bb-order-time { color: var(--muted); font-size: 14px; }
.bb-order-tags { display: flex; gap: 6px; }
.bb-tag-modified { padding: 3px 10px; border-radius: 999px; font-size: 12px; font-weight: 700; background: #fff1d6; color: #8a5a00; }
.bb-tag-cancelled { padding: 3px 10px; border-radius: 999px; font-size: 12px; font-weight: 700; background: #fde4e0; color: #8a1f12; }
.bb-order-lines { list-style: none; margin: 0; padding: 0; display: grid; gap: 6px; }
.bb-order-lines li { display: flex; justify-content: space-between; gap: 12px; }
.bb-order-lines li span:last-child { color: var(--muted); white-space: nowrap; }
.bb-order-total { display: flex; justify-content: space-between; align-items: baseline; padding-top: 10px; border-top: 1px solid var(--line); font-weight: 600; }
.bb-order-total strong { font-family: 'Bricolage Grotesque', 'Figtree', sans-serif; font-size: 20px; }
.bb-admin-row { display: flex; gap: 8px; }
.bb-btn-edit, .bb-btn-cancel, .bb-btn-save, .bb-btn-ghost, .bb-btn-danger { flex: 1; min-height: 40px; padding: 0 12px; border-radius: 8px; font-weight: 600; }
.bb-btn-edit { border: 1px solid var(--line); background: var(--panel-2); color: var(--text); }
.bb-btn-cancel { border: 1px solid #f0b6ae; background: #fde4e0; color: #8a1f12; }
.bb-btn-save { border: 0; background: var(--text); color: #fff; }
.bb-btn-ghost { border: 1px solid var(--line); background: transparent; color: var(--muted); }
.bb-btn-danger { border: 0; background: #b3261e; color: #fff; }
.bb-btn-danger:disabled, .bb-btn-save:disabled { opacity: 0.5; }
.bb-btn-full { width: 100%; flex: none; }

/* Éditeur de commande */
.bb-editor { display: grid; gap: 12px; padding-top: 4px; }
.bb-editor-lines { list-style: none; margin: 0; padding: 0; display: grid; gap: 8px; }
.bb-editor-lines li { display: flex; justify-content: space-between; align-items: center; gap: 8px; padding: 8px 10px; border: 1px solid var(--line); border-radius: 8px; background: var(--panel-2); }
.bb-editor-item-meta { display: grid; }
.bb-editor-item-meta small { color: var(--muted); font-size: 12px; }
.bb-editor-qty { display: inline-flex; align-items: center; gap: 6px; }
.bb-editor-qty button { width: 32px; height: 32px; border: 1px solid var(--line); border-radius: 6px; background: #fff; color: var(--text); font-weight: 700; }
.bb-editor-qty span { min-width: 20px; text-align: center; font-weight: 700; }
.bb-add-select { display: grid; gap: 4px; font-size: 13px; font-weight: 600; }
.bb-add-select select, .bb-code-input { min-height: 40px; padding: 0 10px; border: 1px solid var(--line); border-radius: 8px; background: #fff; color: var(--text); font-size: 16px; }

/* Fenêtres modales (QR, suppression) */
.bb-modal-backdrop { position: fixed; inset: 0; z-index: 60; display: grid; place-items: center; padding: 16px; background: rgba(0, 0, 0, 0.55); }
.bb-modal { width: 100%; max-width: 380px; max-height: 92vh; overflow-y: auto; padding: 20px; border-radius: 16px; background: var(--panel); color: var(--text); display: grid; gap: 14px; }
.bb-modal-head { display: flex; justify-content: space-between; align-items: center; gap: 12px; }
.bb-modal-head h2 { font-size: 20px; }
.bb-modal .bb-close { display: inline-block; flex: 0 0 auto; background: var(--panel-2); color: var(--text); }
.bb-modal-copy { margin: 0; color: var(--muted); font-size: 14px; }
.bb-qr-box { display: grid; place-items: center; padding: 12px; border-radius: 12px; background: #fff; }
.bb-link-row { display: flex; gap: 8px; }
.bb-link-row input { flex: 1; min-width: 0; min-height: 40px; padding: 0 10px; border: 1px solid var(--line); border-radius: 8px; background: var(--panel-2); color: var(--text); }
.bb-link-row .bb-btn-save { flex: 0 0 auto; }

/* Gestion du menu (admin) */
.bb-admin-tabs { display: flex; gap: 8px; margin-bottom: 18px; }
.bb-admin-tabs button { min-height: 42px; padding: 0 22px; border: 1px solid var(--line); border-radius: 999px; background: var(--panel); color: var(--muted); font-weight: 600; }
.bb-admin-tabs button.is-active { background: var(--text); border-color: var(--text); color: #fff; }
.bb-menu-admin { display: grid; gap: 18px; }
.bb-unlock, .bb-menu-form { display: grid; gap: 12px; max-width: 520px; padding: 16px; background: var(--panel); border: 1px solid var(--line); border-radius: 12px; }
.bb-unlock h2, .bb-menu-form h2 { font-size: 20px; }
.bb-form-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
.bb-form-error { margin: 0; color: #a3261a; font-weight: 600; }
.bb-btn-auto { flex: none; }
.bb-mlist { list-style: none; margin: 0; padding: 0; display: grid; gap: 10px; max-width: 720px; }
.bb-mrow { display: grid; gap: 10px; padding: 14px 16px; background: var(--panel); border: 1px solid var(--line); border-radius: 12px; }
.bb-mrow.is-off { opacity: 0.7; background: #f6f7f6; }
.bb-mrow-info { display: grid; gap: 2px; }
.bb-mrow-info strong { font-size: 17px; }
.bb-mrow-meta { color: var(--muted); font-size: 14px; }
.bb-mrow-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.bb-mrow-actions button { flex: none; padding: 0 14px; }
.bb-mrow-form { display: grid; gap: 10px; }
.bb-confirm-text { font-weight: 600; font-size: 14px; }

/* Tablette et ordinateur */
@media (min-width: 900px) {
  .bb-app { padding: 0 32px 48px; }
  .bb-header { margin: 0 -32px 24px; padding: 16px 32px; }
  .bb-app.bb-customer { max-width: none; }
  .bb-customer-layout { display: grid; grid-template-columns: minmax(0, 1fr) 380px; gap: 32px; align-items: start; max-width: 1080px; margin: 0 auto; }
  .bb-tabs { top: 79px; margin: 0 0 12px; padding: 10px 0; }
  .bb-receipt { position: sticky; top: 100px; left: auto; right: auto; bottom: auto; z-index: 1; transform: none; max-height: none; border-radius: 4px; padding-bottom: 0; }
  .bb-receipt-body { max-height: calc(100vh - 140px); }
  .bb-receipt .bb-close { display: none; }
  .bb-cartbar, .bb-backdrop { display: none; }
  .bb-dashboard { max-width: 1180px; margin: 0 auto; }
  .bb-stats { grid-template-columns: 2fr 1fr 1fr; }
  .bb-stat-main { grid-column: auto; }
  .bb-orders { grid-template-columns: repeat(auto-fill, minmax(330px, 1fr)); align-items: start; }
}

@media (prefers-reduced-motion: reduce) { .bb-receipt { transition: none; } }
`;
