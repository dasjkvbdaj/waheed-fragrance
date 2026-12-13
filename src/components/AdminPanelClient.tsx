"use client";

import { useEffect, useState } from "react";
import { Perfume } from "@/types";
import { db } from "@/lib/firebase";
import {
  collection,
  getDocs,
  addDoc,
  updateDoc,
  deleteDoc,
  doc,
  query,
  orderBy,
} from "firebase/firestore";
import {
  uploadImageToSupabase,
  deleteImageFromSupabase,
  getProxiedImageUrl,
} from "@/utils/supabaseUtils";
import { optimizeImage } from "@/utils/imageOptimizer";
import { useStore } from "@/lib/store";

type OrderStatus = "new" | "confirm" | "done";
type OrderFilter = "new" | "confirm" | "done";

function emptyProduct(): Partial<Perfume & { imageData?: string; imageFile?: File }> {
  return {
    name: "",
    category: "unisex",
    image: "/placeholder.jpg",
    sizes: [{ size: "100ml", price: 0 }],
    description: "",
    notes: "",
    imageData: undefined,
    imageFile: undefined,
  };
}

const INPUT_CLASS =
  "w-full p-3.5 rounded-xl bg-primary-dark border border-white/10 text-white placeholder-gray-500 focus:border-accent-gold focus:ring-1 focus:ring-accent-gold/50 outline-none transition duration-300 shadow-inner text-sm sm:text-base";
const LABEL_CLASS =
  "block mb-2 text-accent-gold/90 font-bold tracking-wider uppercase text-xs";
const CARD_CLASS =
  "bg-primary-darker rounded-2xl border border-white/10 shadow-xl overflow-hidden";

interface Order {
  id: string;
  orderId: string;
  customerPhone?: string;
  fullDeliveryAddress: string;
  totalPrice: number;
  status: string;
  createdAt: string;
  phoneNumber: string;
  cartItems: {
    name: string;
    size: string;
    price: number;
    quantity: number;
    image: string;
  }[];
}

function normalizeStatus(status: string): OrderStatus {
  const value = (status || "").toLowerCase();
  if (value === "done") return "done";
  if (value === "confirm" || value === "confirmed") return "confirm";
  return "new";
}

function formatWhatsAppPhone(rawPhone: string): string {
  const digitsOnly = (rawPhone || "").replace(/\D/g, "");
  if (!digitsOnly) return "";
  if (digitsOnly.startsWith("00")) {
    return digitsOnly.slice(2);
  }
  if (digitsOnly.startsWith("0") && digitsOnly.length === 8) {
    return `961${digitsOnly.slice(1)}`;
  }
  return digitsOnly;
}

export default function AdminPanelClient() {
  const {
    products,
    addProduct,
    updateProduct,
    deleteProduct,
    fetchProducts,
    productsLoaded,
  } = useStore();

  const [activeTab, setActiveTab] = useState<"products" | "orders">("orders");

  // Products State
  const [editing, setEditing] = useState<
    Partial<Perfume & { imageData?: string; imageFile?: File }> | null
  >(null);
  const [creating, setCreating] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<Partial<Perfume> | null>(null);

  // Orders State
  const [orders, setOrders] = useState<Order[]>([]);
  const [orderFilter, setOrderFilter] = useState<OrderFilter>("new");
  const [expandedOrder, setExpandedOrder] = useState<string | null>(null);
  const [updatingOrderId, setUpdatingOrderId] = useState<string | null>(null);

  const [loading, setLoading] = useState(false);

  async function fetchList() {
    if (!productsLoaded) setLoading(true);
    try {
      await fetchProducts();
    } catch (err) {
      console.error("Error fetching products:", err);
    } finally {
      setLoading(false);
    }
  }

  async function fetchOrders() {
    setLoading(true);
    try {
      const q = query(collection(db, "orders"), orderBy("createdAt", "desc"));
      const querySnapshot = await getDocs(q);
      const ordersData = querySnapshot.docs.map((d) => ({
        id: d.id,
        ...d.data(),
      })) as Order[];
      setOrders(ordersData);
    } catch (err) {
      console.error("Error fetching orders:", err);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (activeTab === "products") fetchList();
    else fetchOrders();
  }, [activeTab]);

  // --- Product Handlers ---

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    const payload = editing || emptyProduct();

    if (!payload.name || !payload.sizes || payload.sizes.length === 0) {
      alert("Please provide name and at least one size with price.");
      return;
    }

    if (!payload.imageFile && (!payload.image || payload.image === "/placeholder.jpg")) {
      alert("Please select an image.");
      return;
    }

    const hasValidPrice = payload.sizes.every((s) => s.price > 0);
    if (!hasValidPrice) {
      alert("All sizes must have a price greater than 0.");
      return;
    }

    setLoading(true);
    try {
      let imageUrl = payload.image || "";
      if (payload.imageFile) {
        const optimizedFile = await optimizeImage(payload.imageFile);
        imageUrl = await uploadImageToSupabase(optimizedFile);
      }

      const { imageData, imageFile, ...productData } = payload;

      const docRef = await addDoc(collection(db, "products"), {
        ...productData,
        image: imageUrl,
        createdAt: new Date().toISOString(),
      });

      addProduct({ id: docRef.id, image: imageUrl, ...productData } as Perfume);

      setEditing(null);
      setCreating(false);
      alert("Product added successfully!");
    } catch (error) {
      console.error("Error adding product:", error);
      alert("Failed to create product.");
    } finally {
      setLoading(false);
    }
  }

  async function handleUpdate(id: string) {
    if (!editing) return;

    if (!editing.name || !editing.sizes || editing.sizes.length === 0) {
      alert("Please provide name and at least one size with price.");
      return;
    }

    const hasValidPrice = editing.sizes.every((s) => s.price >= 0);
    if (!hasValidPrice) {
      alert("All sizes must have a valid price.");
      return;
    }

    setLoading(true);
    try {
      let imageUrl = editing.image || "";
      if (editing.imageFile) {
        const oldProduct = products.find((p) => p.id === id);
        if (oldProduct && oldProduct.image && oldProduct.image !== "/placeholder.jpg") {
          await deleteImageFromSupabase(oldProduct.image);
        }

        const optimizedFile = await optimizeImage(editing.imageFile);
        imageUrl = await uploadImageToSupabase(optimizedFile);
      }

      const { imageData, imageFile, id: _id, ...productData } = editing;

      const productRef = doc(db, "products", id);
      await updateDoc(productRef, {
        ...productData,
        image: imageUrl,
      });

      updateProduct({ id, image: imageUrl, ...productData } as Perfume);

      setEditing(null);
      alert("Product updated successfully!");
    } catch (error) {
      console.error("Error updating product:", error);
      alert("Failed to update product.");
    } finally {
      setLoading(false);
    }
  }

  async function handleDelete(id: string | undefined) {
    if (!id) return;

    try {
      const productToDelete = products.find((p) => p.id === id);
      if (productToDelete && productToDelete.image && productToDelete.image !== "/placeholder.jpg") {
        await deleteImageFromSupabase(productToDelete.image);
      }

      await deleteDoc(doc(db, "products", id));
      deleteProduct(id);
      alert("Product deleted successfully!");
    } catch (error) {
      console.error("Error deleting product:", error);
      alert("Failed to delete product.");
    }
  }

  // --- Order Handlers ---

  function handleConfirmOrderWhatsApp(order: Order) {
    const cleanPhone = formatWhatsAppPhone(order.phoneNumber || order.customerPhone || "");
    if (!cleanPhone) {
      alert("Customer phone number is missing or invalid.");
      return;
    }

    const totalItemsCount = order.cartItems.reduce(
      (sum, item) => sum + (item.quantity || 1),
      0
    );
    const hasFreeDelivery = totalItemsCount >= 2;
    const deliveryFee = hasFreeDelivery ? 0 : 4;
    const subtotal = order.totalPrice;
    const grandTotal = subtotal + deliveryFee;

    const itemsSummary = order.cartItems
      .map(
        (item) =>
          `- ${item.name} (${item.size}) x${item.quantity} — $${(
            item.price * item.quantity
          ).toFixed(2)}`
      )
      .join("\n");

    const englishDeliveryLine = hasFreeDelivery
      ? "Delivery: Free ($0.00)"
      : `Delivery: $${deliveryFee.toFixed(2)}`;

    const arabicDeliveryLine = hasFreeDelivery
      ? "التوصيل: مجاني ($0.00)"
      : `التوصيل: $${deliveryFee.toFixed(2)}`;

    const englishPart = `Hello, this is a confirmation message for your order #${order.orderId}:

Items:
${itemsSummary}

Subtotal: $${subtotal.toFixed(2)}
${englishDeliveryLine}
Total: $${grandTotal.toFixed(2)}
Delivery Address: ${order.fullDeliveryAddress}

Please reply to confirm that you want us to proceed with this order.`;

    const arabicPart = `مرحباً، هذه رسالة تأكيد لطلبك رقم #${order.orderId}:

المنتجات:
${itemsSummary}

مجموع المنتجات: $${subtotal.toFixed(2)}
${arabicDeliveryLine}
المجموع الكلي: $${grandTotal.toFixed(2)}
عنوان التوصيل: ${order.fullDeliveryAddress}

يرجى الرد لتأكيد رغبتك بالمتابعة وتجهيز هذا الطلب.`;

    const message = `${englishPart}\n\n\n\n---\n\n\n\n${arabicPart}`;

    const whatsappUrl = `https://wa.me/${cleanPhone}?text=${encodeURIComponent(message)}`;
    window.open(whatsappUrl, "_blank", "noopener,noreferrer");
  }

  async function handleChangeOrderStatus(docId: string, nextStatus: OrderStatus) {
    setUpdatingOrderId(docId);
    try {
      await updateDoc(doc(db, "orders", docId), {
        status: nextStatus,
      });
      setOrders((prev) =>
        prev.map((o) => (o.id === docId ? { ...o, status: nextStatus } : o))
      );
    } catch (error) {
      console.error("Error updating order status:", error);
      alert("Failed to update order status.");
    } finally {
      setUpdatingOrderId(null);
    }
  }

  const newCount = orders.filter((o) => normalizeStatus(o.status) === "new").length;
  const confirmCount = orders.filter((o) => normalizeStatus(o.status) === "confirm").length;
  const doneCount = orders.filter((o) => normalizeStatus(o.status) === "done").length;

  const filteredOrders = orders.filter((o) => normalizeStatus(o.status) === orderFilter);

  return (
    <div className="min-h-screen w-full bg-primary-dark text-white px-3 py-5 sm:px-6 md:p-8 font-sans">
      <div className="w-full max-w-6xl mx-auto">
        {/* --- Header --- */}
        <div className="bg-primary-darker/80 border border-white/10 rounded-2xl p-4 sm:p-6 mb-6 shadow-lg">
          <div className="flex flex-col md:flex-row items-center justify-between gap-4">
            <div className="text-center md:text-left">
              <h1 className="text-2xl sm:text-4xl font-extrabold text-transparent bg-clip-text bg-gradient-to-r from-accent-gold to-yellow-200 mb-1">
                Dashboard
              </h1>
              <p className="text-gray-400 text-xs sm:text-sm">
                Manage your exclusive fragrance collection & customer orders.
              </p>
            </div>

            {/* Tab Navigation */}
            <div className="grid grid-cols-2 w-full sm:w-auto bg-primary-dark p-1 rounded-xl border border-white/10">
              <button
                onClick={() => setActiveTab("products")}
                className={`px-5 py-2.5 rounded-lg text-sm font-bold transition ${
                  activeTab === "products"
                    ? "bg-accent-gold text-primary-dark shadow"
                    : "text-gray-400 hover:text-white"
                }`}
              >
                Products
              </button>
              <button
                onClick={() => setActiveTab("orders")}
                className={`px-5 py-2.5 rounded-lg text-sm font-bold transition ${
                  activeTab === "orders"
                    ? "bg-accent-gold text-primary-dark shadow"
                    : "text-gray-400 hover:text-white"
                }`}
              >
                Orders
              </button>
            </div>

            {activeTab === "products" && (
              <button
                onClick={() => {
                  if (creating) {
                    setCreating(false);
                    setEditing(null);
                  } else {
                    setCreating(true);
                    setEditing(emptyProduct());
                  }
                }}
                className={`
                  w-full md:w-auto px-6 py-3 rounded-xl text-sm font-bold shadow-lg transition-all duration-200
                  ${
                    creating
                      ? "bg-gray-700 text-white hover:bg-gray-600"
                      : "bg-gradient-to-r from-accent-gold to-yellow-500 text-primary-dark hover:brightness-105"
                  }
                `}
              >
                {creating ? "Cancel" : "+ New Product"}
              </button>
            )}
          </div>
        </div>

        {/* --- Content --- */}
        {activeTab === "products" ? (
          <>
            {/* --- Editor Section --- */}
            {(creating || (editing && !creating)) && (
              <div
                className={`${CARD_CLASS} p-4 sm:p-8 mb-8 animate-fade-in border-accent-gold/20`}
              >
                <h2 className="text-xl sm:text-2xl font-bold text-accent-gold mb-6 pb-4 border-b border-white/10">
                  {creating ? "Create New Product" : "Edit Product"}
                </h2>

                <form
                  onSubmit={
                    creating
                      ? handleCreate
                      : (e) => {
                          e.preventDefault();
                          handleUpdate(editing?.id!);
                        }
                  }
                >
                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 sm:gap-8">
                    {/* Image Section (4 cols) */}
                    <div className="lg:col-span-4 space-y-3">
                      <div className="aspect-square rounded-2xl overflow-hidden bg-black/40 border-2 border-dashed border-gray-700 flex items-center justify-center relative group">
                        {editing?.image || editing?.imageData ? (
                          <img
                            src={editing.imageData || editing.image}
                            alt="Preview"
                            className="w-full h-full object-cover"
                            loading="lazy"
                          />
                        ) : (
                          <span className="text-gray-500">No Image</span>
                        )}
                        <div className="absolute inset-0 bg-black/60 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                          <p className="text-white text-sm font-medium">Change Image</p>
                        </div>
                        <input
                          type="file"
                          accept="image/*"
                          className="absolute inset-0 opacity-0 cursor-pointer"
                          onChange={(e) => {
                            const file = e.target.files?.[0];
                            if (file) {
                              const reader = new FileReader();
                              reader.onload = () =>
                                setEditing({
                                  ...editing,
                                  imageData: reader.result as string,
                                  imageFile: file,
                                });
                              reader.readAsDataURL(file);
                            }
                          }}
                        />
                      </div>
                      <p className="text-xs text-center text-gray-500">
                        Click to upload (Optimized automagically ✨)
                      </p>
                    </div>

                    {/* Details Section (8 cols) */}
                    <div className="lg:col-span-8 space-y-5">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 sm:gap-6">
                        <div>
                          <label className={LABEL_CLASS}>Product Name</label>
                          <input
                            value={editing?.name ?? ""}
                            onChange={(e) =>
                              setEditing({ ...editing, name: e.target.value })
                            }
                            className={INPUT_CLASS}
                            placeholder="e.g. Midnight Rose"
                          />
                        </div>
                        <div>
                          <label className={LABEL_CLASS}>Category</label>
                          <select
                            value={editing?.category ?? "unisex"}
                            onChange={(e) =>
                              setEditing({ ...editing, category: e.target.value })
                            }
                            className={`${INPUT_CLASS} appearance-none cursor-pointer`}
                          >
                            <option value="men">Men</option>
                            <option value="women">Women</option>
                            <option value="unisex">Unisex</option>
                          </select>
                        </div>
                      </div>

                      <div>
                        <label className={LABEL_CLASS}>Description</label>
                        <input
                          value={editing?.description ?? ""}
                          onChange={(e) =>
                            setEditing({ ...editing, description: e.target.value })
                          }
                          className={INPUT_CLASS}
                          placeholder="Short engaging description..."
                        />
                      </div>

                      <div>
                        <label className={LABEL_CLASS}>Fragrance Notes</label>
                        <textarea
                          value={editing?.notes ?? ""}
                          onChange={(e) =>
                            setEditing({ ...editing, notes: e.target.value })
                          }
                          className={`${INPUT_CLASS} h-24 resize-none`}
                          placeholder="Top: ... Middle: ... Base: ..."
                        />
                      </div>

                      {/* Sizes & Prices */}
                      <div className="bg-primary-dark/60 rounded-xl p-4 border border-white/5">
                        <div className="flex justify-between items-center mb-4">
                          <label className={LABEL_CLASS}>Sizes & Prices</label>
                          <button
                            type="button"
                            onClick={() =>
                              setEditing({
                                ...editing,
                                sizes: [
                                  ...(editing?.sizes || []),
                                  { size: "50ml", price: 0 },
                                ],
                              })
                            }
                            className="text-xs bg-accent-gold text-primary-dark px-3.5 py-1.5 rounded-lg font-bold hover:bg-yellow-400 transition whitespace-nowrap"
                          >
                            + Add Variant
                          </button>
                        </div>
                        <div className="space-y-3 max-h-44 overflow-y-auto pr-1 custom-scrollbar">
                          {(editing?.sizes || []).map((s, idx) => (
                            <div
                              key={idx}
                              className="flex items-center gap-2 p-2 bg-black/25 rounded-xl"
                            >
                              <div className="flex-grow grid grid-cols-2 gap-2">
                                <input
                                  value={s.size}
                                  onChange={(e) => {
                                    const newSizes = [...(editing?.sizes || [])];
                                    newSizes[idx].size = e.target.value;
                                    setEditing({ ...editing, sizes: newSizes });
                                  }}
                                  className={`${INPUT_CLASS} py-2.5`}
                                  placeholder="Size (e.g. 50ml)"
                                />
                                <input
                                  type="number"
                                  value={s.price}
                                  onChange={(e) => {
                                    const newSizes = [...(editing?.sizes || [])];
                                    newSizes[idx].price = Number(e.target.value);
                                    setEditing({ ...editing, sizes: newSizes });
                                  }}
                                  className={`${INPUT_CLASS} py-2.5`}
                                  placeholder="Price"
                                />
                              </div>
                              <button
                                type="button"
                                onClick={() => {
                                  const newSizes = (editing?.sizes || []).filter(
                                    (_, i) => i !== idx
                                  );
                                  setEditing({ ...editing, sizes: newSizes });
                                }}
                                className="text-red-400 hover:text-red-300 p-2 flex-shrink-0"
                              >
                                <svg
                                  className="w-5 h-5"
                                  fill="none"
                                  stroke="currentColor"
                                  viewBox="0 0 24 24"
                                >
                                  <path
                                    strokeLinecap="round"
                                    strokeLinejoin="round"
                                    strokeWidth="2"
                                    d="M6 18L18 6M6 6l12 12"
                                  />
                                </svg>
                              </button>
                            </div>
                          ))}
                        </div>
                      </div>

                      <div className="flex justify-end pt-2">
                        <button
                          type="submit"
                          disabled={loading}
                          className="w-full sm:w-auto px-8 py-3.5 bg-accent-gold text-primary-dark font-bold rounded-xl shadow-lg hover:bg-yellow-400 transition disabled:opacity-50"
                        >
                          {loading
                            ? "Saving..."
                            : creating
                            ? "Create Product"
                            : "Save Changes"}
                        </button>
                      </div>
                    </div>
                  </div>
                </form>
              </div>
            )}

            {/* --- Product List (Mobile) --- */}
            <div className="md:hidden space-y-4">
              {loading && !creating && !editing ? (
                <p className="text-center text-gray-500 py-8">Loading...</p>
              ) : (
                products.map((p) => (
                  <div
                    key={p.id}
                    className={`${CARD_CLASS} flex flex-col border-white/10`}
                  >
                    <div className="relative h-48 w-full">
                      <img
                        src={getProxiedImageUrl(p.image)}
                        alt={p.name}
                        className="w-full h-full object-cover"
                        loading="lazy"
                      />
                      <div className="absolute top-3 right-3 bg-black/70 backdrop-blur-md px-3 py-1 rounded-full text-xs font-bold text-accent-gold border border-accent-gold/20 uppercase">
                        {p.category}
                      </div>
                    </div>
                    <div className="p-4 flex-1 flex flex-col">
                      <h3 className="text-lg font-bold text-white mb-1">{p.name}</h3>
                      <p className="text-gray-400 text-xs sm:text-sm mb-3 line-clamp-2">
                        {p.description}
                      </p>
                      <div className="flex flex-wrap gap-1.5 mb-4">
                        {p.sizes.map((s) => (
                          <span
                            key={s.size}
                            className="text-xs bg-white/5 border border-white/10 px-2.5 py-1 rounded-md text-gray-300"
                          >
                            {s.size} • ${s.price}
                          </span>
                        ))}
                      </div>
                      <div className="mt-auto grid grid-cols-2 gap-2.5">
                        <button
                          onClick={() => {
                            setEditing(p);
                            setCreating(false);
                            window.scrollTo({ top: 0, behavior: "smooth" });
                          }}
                          className="py-2.5 rounded-xl bg-white/10 text-white text-sm font-semibold hover:bg-white/15 transition"
                        >
                          Edit
                        </button>
                        <button
                          onClick={() => setConfirmDelete(p)}
                          className="py-2.5 rounded-xl bg-red-500/15 text-red-400 text-sm font-semibold hover:bg-red-500/25 transition"
                        >
                          Delete
                        </button>
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>

            {/* --- Product List (Desktop) --- */}
            <div className="hidden md:block">
              <div className={`${CARD_CLASS} overflow-hidden`}>
                <table className="w-full text-left">
                  <thead className="bg-white/5 text-accent-gold text-xs uppercase tracking-wider">
                    <tr>
                      <th className="p-5 font-bold">Product</th>
                      <th className="p-5 font-bold">Category</th>
                      <th className="p-5 font-bold">Variants</th>
                      <th className="p-5 font-bold text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/5">
                    {loading && !creating && !editing ? (
                      <tr>
                        <td colSpan={4} className="p-8 text-center text-gray-500">
                          Loading...
                        </td>
                      </tr>
                    ) : (
                      products.map((p) => (
                        <tr
                          key={p.id}
                          className="hover:bg-white/5 transition duration-150 group"
                        >
                          <td className="p-4">
                            <div className="flex items-center gap-4">
                              <img
                                src={getProxiedImageUrl(p.image)}
                                alt={p.name}
                                className="w-16 h-16 rounded-xl object-cover bg-gray-800"
                                loading="lazy"
                              />
                              <div>
                                <p className="font-bold text-white group-hover:text-accent-gold transition">
                                  {p.name}
                                </p>
                                <p className="text-xs text-gray-400 truncate max-w-[240px]">
                                  {p.description}
                                </p>
                              </div>
                            </div>
                          </td>
                          <td className="p-4">
                            <span className="px-3 py-1 rounded-full text-xs font-medium bg-white/5 text-gray-300 border border-white/10 uppercase">
                              {p.category}
                            </span>
                          </td>
                          <td className="p-4">
                            <div className="flex flex-wrap gap-2">
                              {p.sizes.map((s) => (
                                <span
                                  key={s.size}
                                  className="text-xs text-gray-300 bg-black/25 px-2.5 py-1 rounded-lg"
                                >
                                  {s.size} • ${s.price}
                                </span>
                              ))}
                            </div>
                          </td>
                          <td className="p-4 text-right">
                            <div className="flex justify-end gap-2">
                              <button
                                onClick={() => {
                                  setEditing(p);
                                  setCreating(false);
                                  window.scrollTo({ top: 0, behavior: "smooth" });
                                }}
                                className="p-2.5 hover:bg-accent-gold/20 rounded-xl text-accent-gold transition"
                                title="Edit"
                              >
                                <svg
                                  className="w-5 h-5"
                                  fill="none"
                                  stroke="currentColor"
                                  viewBox="0 0 24 24"
                                >
                                  <path
                                    strokeLinecap="round"
                                    strokeLinejoin="round"
                                    strokeWidth="2"
                                    d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z"
                                  />
                                </svg>
                              </button>
                              <button
                                onClick={() => setConfirmDelete(p)}
                                className="p-2.5 hover:bg-red-500/20 rounded-xl text-red-400 transition"
                                title="Delete"
                              >
                                <svg
                                  className="w-5 h-5"
                                  fill="none"
                                  stroke="currentColor"
                                  viewBox="0 0 24 24"
                                >
                                  <path
                                    strokeLinecap="round"
                                    strokeLinejoin="round"
                                    strokeWidth="2"
                                    d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"
                                  />
                                </svg>
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </>
        ) : (
          /* --- Orders Section --- */
          <div className="space-y-5">
            {/* Three Order Status Filters: New / Confirm / Done */}
            <div className="grid grid-cols-3 gap-2.5 sm:flex sm:flex-wrap sm:gap-3">
              <button
                onClick={() => setOrderFilter("new")}
                className={`px-3 sm:px-5 py-3 rounded-xl text-xs sm:text-sm font-bold transition border text-center ${
                  orderFilter === "new"
                    ? "bg-accent-gold text-primary-dark border-accent-gold shadow-md"
                    : "bg-primary-darker text-gray-300 border-white/10 hover:border-accent-gold/40"
                }`}
              >
                New ({newCount})
              </button>
              <button
                onClick={() => setOrderFilter("confirm")}
                className={`px-3 sm:px-5 py-3 rounded-xl text-xs sm:text-sm font-bold transition border text-center ${
                  orderFilter === "confirm"
                    ? "bg-blue-500 text-white border-blue-400 shadow-md"
                    : "bg-primary-darker text-gray-300 border-white/10 hover:border-blue-400/40"
                }`}
              >
                Confirm ({confirmCount})
              </button>
              <button
                onClick={() => setOrderFilter("done")}
                className={`px-3 sm:px-5 py-3 rounded-xl text-xs sm:text-sm font-bold transition border text-center ${
                  orderFilter === "done"
                    ? "bg-green-600 text-white border-green-500 shadow-md"
                    : "bg-primary-darker text-gray-300 border-white/10 hover:border-green-500/40"
                }`}
              >
                Done ({doneCount})
              </button>
            </div>

            {loading ? (
              <p className="text-center text-gray-400 py-10">Loading orders...</p>
            ) : filteredOrders.length === 0 ? (
              <div className={`${CARD_CLASS} p-10 text-center text-gray-400`}>
                No {orderFilter} orders found.
              </div>
            ) : (
              filteredOrders.map((order) => {
                const currentStatus = normalizeStatus(order.status);
                const borderStyle =
                  currentStatus === "new"
                    ? "border-l-accent-gold"
                    : currentStatus === "confirm"
                    ? "border-l-blue-500"
                    : "border-l-green-500";

                const orderDate = new Date(order.createdAt);

                return (
                  <div
                    key={order.id}
                    className={`${CARD_CLASS} p-4 sm:p-6 border-l-4 ${borderStyle}`}
                  >
                    <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                      {/* Order Info */}
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between md:justify-start gap-3">
                          <h3 className="text-lg sm:text-xl font-extrabold text-white tracking-tight">
                            Order #{order.orderId}
                          </h3>
                          {currentStatus === "new" && (
                            <span className="px-2.5 py-0.5 rounded-md text-xs font-extrabold bg-accent-gold text-primary-dark uppercase">
                              New
                            </span>
                          )}
                          {currentStatus === "confirm" && (
                            <span className="px-2.5 py-0.5 rounded-md text-xs font-extrabold bg-blue-500/20 text-blue-300 uppercase">
                              Confirm
                            </span>
                          )}
                          {currentStatus === "done" && (
                            <span className="px-2.5 py-0.5 rounded-md text-xs font-extrabold bg-green-500/20 text-green-300 uppercase">
                              Done
                            </span>
                          )}
                        </div>

                        <p className="text-xs sm:text-sm text-gray-300 font-medium">
                          {orderDate.toLocaleDateString("en-GB", {
                            day: "numeric",
                            month: "long",
                            year: "numeric",
                          })}{" "}
                          <span className="text-gray-500">•</span>{" "}
                          <span className="text-gray-400">
                            {orderDate.toLocaleTimeString("en-US", {
                              hour: "numeric",
                              minute: "2-digit",
                            })}
                          </span>
                        </p>

                        <p className="text-xl sm:text-2xl font-extrabold text-accent-gold pt-0.5">
                          ${order.totalPrice.toFixed(2)}
                        </p>
                      </div>

                      {/* Order Action Buttons */}
                      <div className="flex flex-col gap-2.5 w-full md:w-auto">
                        {/* WhatsApp Confirm Button + Expand Details */}
                        <div className="flex items-center gap-2 w-full">
                          <button
                            onClick={() => handleConfirmOrderWhatsApp(order)}
                            className="flex-1 px-5 py-3 rounded-xl bg-emerald-600 text-white text-sm font-bold hover:bg-emerald-500 active:scale-[0.99] transition shadow-md"
                          >
                            Confirm Order
                          </button>

                          <button
                            onClick={() =>
                              setExpandedOrder(expandedOrder === order.id ? null : order.id)
                            }
                            className="p-3 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-gray-300 transition flex items-center justify-center"
                            aria-label="Toggle order details"
                          >
                            <svg
                              className={`w-5 h-5 transform transition-transform duration-200 ${
                                expandedOrder === order.id ? "rotate-180" : ""
                              }`}
                              fill="none"
                              stroke="currentColor"
                              viewBox="0 0 24 24"
                            >
                              <path
                                strokeLinecap="round"
                                strokeLinejoin="round"
                                strokeWidth="2"
                                d="M19 9l-7 7-7-7"
                              />
                            </svg>
                          </button>
                        </div>

                        {/* Three Fixed Status Buttons: New / Confirm / Done */}
                        <div className="grid grid-cols-3 gap-2 w-full">
                          <button
                            disabled={updatingOrderId === order.id || currentStatus === "new"}
                            onClick={() => handleChangeOrderStatus(order.id, "new")}
                            className={`px-3 py-2.5 rounded-xl text-xs sm:text-sm font-bold transition border ${
                              currentStatus === "new"
                                ? "bg-accent-gold text-primary-dark border-accent-gold opacity-80 cursor-default"
                                : "bg-white/5 text-gray-200 border-white/10 hover:border-accent-gold/50 hover:bg-white/10 disabled:opacity-50"
                            }`}
                          >
                            New
                          </button>

                          <button
                            disabled={
                              updatingOrderId === order.id || currentStatus === "confirm"
                            }
                            onClick={() => handleChangeOrderStatus(order.id, "confirm")}
                            className={`px-3 py-2.5 rounded-xl text-xs sm:text-sm font-bold transition border ${
                              currentStatus === "confirm"
                                ? "bg-blue-600 text-white border-blue-500 opacity-80 cursor-default"
                                : "bg-blue-600/15 text-blue-300 border-blue-500/30 hover:bg-blue-600/25 disabled:opacity-50"
                            }`}
                          >
                            Confirm
                          </button>

                          <button
                            disabled={updatingOrderId === order.id || currentStatus === "done"}
                            onClick={() => handleChangeOrderStatus(order.id, "done")}
                            className={`px-3 py-2.5 rounded-xl text-xs sm:text-sm font-bold transition border ${
                              currentStatus === "done"
                                ? "bg-green-600 text-white border-green-500 opacity-80 cursor-default"
                                : "bg-green-600/15 text-green-300 border-green-500/30 hover:bg-green-600/25 disabled:opacity-50"
                            }`}
                          >
                            Done
                          </button>
                        </div>
                      </div>
                    </div>

                    {/* Expanded Details */}
                    {expandedOrder === order.id && (
                      <div className="mt-5 pt-5 border-t border-white/10 animate-fade-in space-y-4">
                        <div>
                          <h4 className="text-xs font-bold text-accent-gold uppercase tracking-wider mb-3">
                            Order Items
                          </h4>
                          <div className="space-y-2.5">
                            {order.cartItems.map((item, idx) => (
                              <div
                                key={idx}
                                className="flex items-center gap-3 bg-black/30 border border-white/5 p-2.5 rounded-xl"
                              >
                                <img
                                  src={getProxiedImageUrl(item.image)}
                                  alt={item.name}
                                  className="w-12 h-12 rounded-lg object-cover flex-shrink-0"
                                />
                                <div className="flex-1 min-w-0">
                                  <p className="text-sm font-bold text-white truncate">
                                    {item.name}
                                  </p>
                                  <p className="text-xs text-gray-400">
                                    {item.size} × {item.quantity}
                                  </p>
                                </div>
                                <p className="text-sm font-bold text-accent-gold">
                                  ${(item.price * item.quantity).toFixed(2)}
                                </p>
                              </div>
                            ))}
                          </div>
                        </div>

                        <div className="bg-black/25 border border-white/5 rounded-xl p-3.5 space-y-2 text-xs sm:text-sm text-gray-300">
                          <p>
                            <span className="font-bold text-white">Full Address:</span>{" "}
                            {order.fullDeliveryAddress}
                          </p>
                          <p>
                            <span className="font-bold text-white">Phone Number:</span>{" "}
                            {order.phoneNumber}
                          </p>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        )}

        {/* --- Delete Modal --- */}
        {confirmDelete && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-fade-in">
            <div className="bg-primary-darker border border-red-500/20 rounded-2xl p-6 sm:p-8 max-w-sm w-full shadow-2xl">
              <div className="text-center">
                <div className="w-14 h-14 bg-red-500/10 rounded-full flex items-center justify-center mx-auto mb-4">
                  <svg
                    className="w-7 h-7 text-red-500"
                    fill="none"
                    stroke="currentColor"
                    viewBox="0 0 24 24"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth="2"
                      d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z"
                    />
                  </svg>
                </div>
                <h3 className="text-xl font-bold text-white mb-2">Delete Product?</h3>
                <p className="text-gray-400 text-sm mb-6">
                  Are you sure you want to delete{" "}
                  <span className="text-white font-semibold">{confirmDelete.name}</span>?
                  This action cannot be undone.
                </p>
                <div className="grid grid-cols-2 gap-3">
                  <button
                    onClick={() => setConfirmDelete(null)}
                    className="py-2.5 rounded-xl bg-gray-700 text-white font-medium hover:bg-gray-600 transition"
                  >
                    Cancel
                  </button>
                  <button
                    onClick={async () => {
                      await handleDelete(confirmDelete.id);
                      setConfirmDelete(null);
                    }}
                    className="py-2.5 rounded-xl bg-red-600 text-white font-bold hover:bg-red-500 transition"
                  >
                    Delete
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

      <style jsx global>{`
        .custom-scrollbar::-webkit-scrollbar {
          width: 6px;
        }
        .custom-scrollbar::-webkit-scrollbar-track {
          background: rgba(255, 255, 255, 0.05);
        }
        .custom-scrollbar::-webkit-scrollbar-thumb {
          background: rgba(212, 175, 55, 0.3);
          border-radius: 10px;
        }
        .custom-scrollbar::-webkit-scrollbar-thumb:hover {
          background: rgba(212, 175, 55, 0.5);
        }
      `}</style>
    </div>
  );
}
