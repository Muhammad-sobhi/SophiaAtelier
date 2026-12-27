import React, { useState, useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import { apiClient, getStorageUrl } from '@/lib/api-client';
import { autoTranslateText } from '@/lib/auto-translate';
import { Search, Plus, X, Trash2, Edit3, Sparkles, Ruler, DollarSign, Languages, ChevronRight, ChevronLeft, Calendar, ArrowUp, ArrowDown, GripVertical, Star, Check } from 'lucide-react';
import { confirmDialog } from '@/components/ui/ConfirmDialog';
import { toast } from '@/components/ui/Toast';

const DRESS_STAGES = [
{ id: 'ready', label: 'جاهز', color: 'text-emerald-600 bg-emerald-50 border-emerald-100' },
{ id: 'booked', label: 'محجوز', color: 'text-blue-600 bg-blue-50 border-blue-100' }];


export default function DressesPage() {
  const [activeTab, setActiveTab] = useState('all'); // 'all' | 'best_sellers'
  const [bestSellersList, setBestSellersList] = useState([]);
  const [isLoadingBestSellers, setIsLoadingBestSellers] = useState(false);
  const [isReordering, setIsReordering] = useState(false);
  const [draggedIndex, setDraggedIndex] = useState(null);

  const [dressesList, setDressesList] = useState([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [categories, setCategories] = useState([]);
  const [collections, setCollections] = useState([]);
  const [designers, setDesigners] = useState([]);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [deleteConfirm, setDeleteConfirm] = useState(null);

  // Pagination states
  const [currentPage, setCurrentPage] = useState(1);
  const [perPage, setPerPage] = useState('15');
  const [paginationMeta, setPaginationMeta] = useState({
    total: 0,
    lastPage: 1,
    from: 0,
    to: 0,
  });

  // Form states for new/edit dress
  const [editingDress, setEditingDress] = useState(null);
  const [newCode, setNewCode] = useState('');
  const [newName, setNewName] = useState('');
  const [newNameAr, setNewNameAr] = useState('');
  const [newDescription, setNewDescription] = useState('');
  const [newDescriptionAr, setNewDescriptionAr] = useState('');
  const [newFabric, setNewFabric] = useState('');
  const [newFabricAr, setNewFabricAr] = useState('');
  const [newDesigner, setNewDesigner] = useState('');
  const [newDesignerAr, setNewDesignerAr] = useState('');
  const [newPurchasePrice, setNewPurchasePrice] = useState('');
  const [newPurchaseDate, setNewPurchaseDate] = useState('');
  // The cost of a dress with a recorded purchase follows that purchase (finance page)
  const purchaseLocked = Boolean(editingDress?.has_purchase);
  const [newRentalCost, setNewRentalCost] = useState('');
  const [newTryingFee, setNewTryingFee] = useState('');
  const [newSize, setNewSize] = useState('');
  const [newWeightFrom, setNewWeightFrom] = useState('');
  const [newWeightTo, setNewWeightTo] = useState('');
  const [newColor, setNewColor] = useState('');
  const [newColorAr, setNewColorAr] = useState('');
  const [newNewCollection, setNewNewCollection] = useState(false);
  const [isWebsiteVisible, setIsWebsiteVisible] = useState(true);
  // Bought but not in the shop yet: kept out of bookings and the website until received
  const [awaitingReceipt, setAwaitingReceipt] = useState(false);
  const [expectedReceiptDate, setExpectedReceiptDate] = useState('');
  const [isBestSeller, setIsBestSeller] = useState(false);
  const [isTranslating, setIsTranslating] = useState(false);
  const [codeError, setCodeError] = useState('');

  // Category & Collection selection options
  const [selectedCategoryId, setSelectedCategoryId] = useState('');
  const [selectedCollectionId, setSelectedCollectionId] = useState('');
  const [isAddingNewCategory, setIsAddingNewCategory] = useState(false);
  const [newCategoryName, setNewCategoryName] = useState('');
  const [newCategoryImageFile, setNewCategoryImageFile] = useState(null);
  const [newCategoryImagePreview, setNewCategoryImagePreview] = useState('');

  const resetForm = () => {
    setNewCode('');
    setNewName('');
    setNewNameAr('');
    setNewDescription('');
    setNewDescriptionAr('');
    setNewFabric('');
    setNewFabricAr('');
    setNewDesigner('');
    setNewDesignerAr('');
    setNewPurchasePrice('');
    setNewPurchaseDate('');
    setNewRentalCost('');
    setNewTryingFee('');
    setNewSize('');
    setNewWeightFrom('');
    setNewWeightTo('');
    setNewColor('');
    setNewColorAr('');
    setNewNewCollection(false);
    setIsWebsiteVisible(true);
    setAwaitingReceipt(false);
    setExpectedReceiptDate('');
    setIsBestSeller(false);
    setCodeError('');
    setIsAddingNewCategory(false);
    setNewCategoryName('');
    setNewCategoryImageFile(null);
    setNewCategoryImagePreview('');
    setDressImages([]);
    setImagePreviewUrls([]);
    setAccessories(['']);
  };

  const handleDeleteCategory = async (catId) => {
    const targetCat = categories.find((c) => c.id.toString() === catId.toString());
    if (!targetCat) return;
    if (!await confirmDialog(`هل أنت تأكد من حذف التصنيف "${targetCat.name}"؟`)) return;

    try {
      await apiClient.delete(`/categories/${catId}`);
      loadDependencies();
    } catch (err) {
      console.error('Failed to delete category:', err);
      toast.error('تعذر حذف التصنيف لوجود عناصر مرتبطة به أو حدث خطأ أثناء الحذف.');
    }
  };

  // Image upload states
  const [dressImages, setDressImages] = useState([]);
  const [imagePreviewUrls, setImagePreviewUrls] = useState([]);
  const [isSaving, setIsSaving] = useState(false);

  // Accessories list states
  const [accessories, setAccessories] = useState(['']);

  const fetchDresses = async (page = currentPage, pageLimit = perPage, search = searchQuery) => {
    try {
      // Dresses bought but not received yet are shown here with their own badge
      const params = { include_unreceived: 1 };
      if (pageLimit !== 'all') {
        params.page = page;
        params.per_page = pageLimit;
      } else {
        params.per_page = 'all';
      }
      if (search && search.trim()) {
        params.search = search.trim();
      }

      const response = await apiClient.get('/dresses', { params });

      const items = Array.isArray(response)
        ? response
        : (Array.isArray(response?.data) ? response.data : (Array.isArray(response?.data?.data) ? response.data.data : []));

      const sortedList = [...items].sort((a, b) => String(a.code || '').localeCompare(String(b.code || ''), undefined, { numeric: true, sensitivity: 'base' }));
      setDressesList(sortedList);
      setPaginationMeta({
        total: response?.total ?? response?.meta?.total ?? items.length,
        lastPage: response?.last_page ?? response?.meta?.last_page ?? 1,
        from: response?.from ?? response?.meta?.from ?? (items.length > 0 ? 1 : 0),
        to: response?.to ?? response?.meta?.to ?? items.length,
      });
    } catch (e) {
      console.error('Failed to fetch dresses:', e);
    }
  };

  const loadDependencies = () => {
    apiClient.get('/categories').then((res) => {
      const list = Array.isArray(res) ? res : res.data || [];
      setCategories(list);
      if (list.length > 0) setSelectedCategoryId(list[0].id.toString());
    }).catch(() => {});

    apiClient.get('/collections').then((res) => {
      const list = Array.isArray(res) ? res : res.data || [];
      setCollections(list);
    }).catch(() => {});

    apiClient.get('/designers').then((res) => {
      setDesigners(Array.isArray(res) ? res : res.data || []);
    }).catch(() => {});
  };

  useEffect(() => {
    loadDependencies();
    fetchBestSellers();
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      fetchDresses(1, perPage, searchQuery);
      setCurrentPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [searchQuery, perPage]);

  const handleAddDressSubmit = async (e) => {
    e.preventDefault();
    if (!newName.trim()) return;
    if (awaitingReceipt && !expectedReceiptDate) {
      toast.error('حدد تاريخ الاستلام المتوقع');
      return;
    }

    // 1. Resolve & Sanitize Designer
    let cleanDesignerEn = newDesigner.trim();
    let cleanDesignerAr = newDesignerAr.trim();

    if (/^isbridal$/i.test(cleanDesignerEn) || cleanDesignerEn.toLowerCase().includes('isbridal')) {
      cleanDesignerEn = 'Esraa El Qsas';
    }
    if (!cleanDesignerEn && !cleanDesignerAr) {
      cleanDesignerEn = 'Esraa El Qsas';
      cleanDesignerAr = 'اسراء القصاص';
    }

    const designerNameEn = cleanDesignerEn || cleanDesignerAr;
    const designerNameArVal = cleanDesignerAr || cleanDesignerEn;

    let designerId = null;
    const matchedDesigner = designers.find((d) => 
      (d.name && d.name.trim().toLowerCase() === designerNameEn.toLowerCase()) || 
      (d.name_ar && d.name_ar.trim().toLowerCase() === designerNameArVal.toLowerCase())
    );

    if (matchedDesigner) {
      designerId = matchedDesigner.id;
      if (/^isbridal$/i.test(matchedDesigner.name) || (matchedDesigner.name && matchedDesigner.name.toLowerCase().includes('isbridal'))) {
        try {
          await apiClient.put(`/designers/${matchedDesigner.id}`, {
            name: 'Esraa El Qsas',
            name_ar: matchedDesigner.name_ar || 'اسراء القصاص'
          });
        } catch (err) {
          console.error('Failed to auto-fix Isbridal designer:', err);
        }
      }
    } else {
      try {
        const desRes = await apiClient.post('/designers', {
          name: designerNameEn,
          name_ar: designerNameArVal
        });
        designerId = desRes.id || desRes.data?.id;
      } catch (err) {
        console.error('Failed to create designer:', err);
      }
    }
    if (!designerId) designerId = designers[0]?.id || 1;

    // 2. Resolve or Create Category
    let categoryId = null;
    if (isAddingNewCategory && newCategoryName.trim()) {
      try {
        const catFd = new FormData();
        catFd.append('name', newCategoryName.trim());
        catFd.append('description', `تصنيف تم إنشاؤه تلقائياً: ${newCategoryName.trim()}`);
        if (newCategoryImageFile) {
          catFd.append('image', newCategoryImageFile);
        }
        const catRes = await apiClient.postFormData('/categories', catFd);
        categoryId = catRes.id || catRes.data?.id;
      } catch (err) {
        console.error('Failed to create category:', err);
      }
    } else {
      categoryId = parseInt(selectedCategoryId);
    }
    if (!categoryId) categoryId = categories[0]?.id || 1;

    const priceNum = parseFloat(newPurchasePrice.toString().replace(/[^\d.]/g, '')) || 0;
    const rentalNum = parseFloat(newRentalCost.toString().replace(/[^\d.]/g, '')) || 0;
    const tryingNum = newTryingFee ? parseFloat(newTryingFee.toString().replace(/[^\d.]/g, '')) : 0;

    const wFrom = newWeightFrom ? parseInt(newWeightFrom) : null;
    const wTo = newWeightTo ? parseInt(newWeightTo) : null;
    const sizeStr = wFrom || wTo ? `${wFrom || 0}kg up to ${wTo || 0}kg` : newSize;

    // Filter valid accessories
    const validAccs = accessories.map((a) => a.trim()).filter((a) => a.length > 0);

    try {
      setIsSaving(true);
      let dressId = null;
      const dressPayload = {
        code: newCode.trim() || null,
        name: newName,
        name_ar: newNameAr || newName,
        description: newDescription,
        description_ar: newDescriptionAr || newDescription,
        fabric: newFabric,
        fabric_ar: newFabricAr || newFabric,
        category_id: categoryId,
        collection_id: selectedCollectionId ? parseInt(selectedCollectionId) : null,
        designer_id: designerId,
        purchase_price: priceNum,
        purchase_date: newPurchaseDate || null,
        rental_price: rentalNum,
        trying_fee: tryingNum,
        size: sizeStr,
        weight_from: wFrom,
        weight_to: wTo,
        color: newColor,
        color_ar: newColorAr || newColor,
        accessories: validAccs,
        new_collection: newNewCollection ? 1 : 0,
        is_website_visible: isWebsiteVisible ? 1 : 0,
        awaiting_receipt: awaitingReceipt ? 1 : 0,
        expected_receipt_date: awaitingReceipt ? expectedReceiptDate : null,
        is_best_seller: isBestSeller ? 1 : 0,
      };

      if (editingDress) {
        const res = await apiClient.put(`/dresses/${editingDress.id}`, dressPayload);
        dressId = editingDress.id;
      } else {
        const res = await apiClient.post('/dresses', {
          ...dressPayload,
          status: 'available'
        });
        dressId = res.data?.id || res.id;
      }

      // Upload images/videos if any are selected
      if (dressImages.length > 0 && dressId) {
        const fd = new FormData();
        dressImages.forEach((img) => fd.append('images[]', img));
        try {
          await apiClient.postFormData(`/dresses/${dressId}/images`, fd);
        } catch (imgErr) {
          console.error('Failed to upload media:', imgErr);
          const uploadMsg = imgErr?.data?.message || imgErr?.response?.data?.message || imgErr?.message || 'تعذر رفع بعض ملفات الصور أو الفيديو';
          toast.warning(`تم حفظ بيانات الفستان، لكن حدث خطأ أثناء رفع الوسائط: ${uploadMsg}`);
        }
      }

      fetchDresses();
      fetchBestSellers();
      loadDependencies();
      setIsModalOpen(false);
      setEditingDress(null);
      resetForm();
    } catch (err) {
      console.error('Failed to save dress:', err);
      if (err.response?.status === 422 || err.status === 422 || err.data?.errors) {
        const errors = err.response?.data?.errors || err.data?.errors || {};
        if (errors.code) {
          const codeMsg = Array.isArray(errors.code) ? errors.code[0] : errors.code;
          setCodeError(`كود الفستان مستخدم بالفعل: (${codeMsg})`);
        } else {
          const firstKey = Object.keys(errors)[0];
          const firstMsg = firstKey && Array.isArray(errors[firstKey]) ? errors[firstKey][0] : (err.response?.data?.message || err.message || 'بيانات غير صالحة');
          toast.error('تعذر حفظ الفستان: ' + firstMsg);
        }
      } else {
        toast.error('حدث خطأ أثناء حفظ الفستان. يرجى التأكد من البيانات والمحاولة مجدداً.');
      }
    } finally {
      setIsSaving(false);
    }
  };

  const handleToggleWebsiteVisibility = async (dress) => {
    try {
      const updatedVisibility = !(dress.is_website_visible !== false && dress.is_website_visible !== 0);
      await apiClient.put(`/dresses/${dress.id}`, {
        is_website_visible: updatedVisibility ? 1 : 0
      });
      fetchDresses();
    } catch (e) {
      console.error('Failed to update website visibility:', e);
    }
  };

  const fetchBestSellers = async () => {
    try {
      setIsLoadingBestSellers(true);
      const res = await apiClient.get('/dresses', {
        params: {
          best_sellers_only: 1,
          per_page: 'all'
        }
      });
      const list = Array.isArray(res) ? res : res.data || [];
      setBestSellersList(list);
    } catch (err) {
      console.error('Failed to fetch best sellers:', err);
    } finally {
      setIsLoadingBestSellers(false);
    }
  };

  const handleToggleBestSeller = async (dress) => {
    try {
      const willBeBestSeller = !dress.is_best_seller;
      setDressesList((prev) =>
        prev.map((d) => (d.id === dress.id ? { ...d, is_best_seller: willBeBestSeller } : d))
      );
      await apiClient.patch(`/dresses/${dress.id}/best-seller`);
      fetchDresses();
      fetchBestSellers();
    } catch (e) {
      console.error('Failed to toggle best seller:', e);
      fetchDresses();
      fetchBestSellers();
    }
  };

  const saveBestSellersOrder = async (orderedList) => {
    try {
      setIsReordering(true);
      const ids = orderedList.map((d) => d.id);
      await apiClient.post('/dresses/best-sellers/reorder', { ids });
      fetchBestSellers();
      fetchDresses();
    } catch (err) {
      console.error('Failed to save best sellers order:', err);
      toast.error('تعذر حفظ ترتيب الفساتين الأكثر طلباً.');
      fetchBestSellers();
    } finally {
      setIsReordering(false);
    }
  };

  const handleMoveUp = async (index) => {
    if (index === 0) return;
    const updated = [...bestSellersList];
    const [item] = updated.splice(index, 1);
    updated.splice(index - 1, 0, item);
    setBestSellersList(updated);
    await saveBestSellersOrder(updated);
  };

  const handleMoveDown = async (index) => {
    if (index >= bestSellersList.length - 1) return;
    const updated = [...bestSellersList];
    const [item] = updated.splice(index, 1);
    updated.splice(index + 1, 0, item);
    setBestSellersList(updated);
    await saveBestSellersOrder(updated);
  };

  const handleDragStart = (e, index) => {
    setDraggedIndex(index);
    e.dataTransfer.effectAllowed = 'move';
  };

  const handleDragOver = (e, index) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
  };

  const handleDrop = async (e, targetIndex) => {
    e.preventDefault();
    if (draggedIndex === null || draggedIndex === targetIndex) return;

    const updated = [...bestSellersList];
    const [moved] = updated.splice(draggedIndex, 1);
    updated.splice(targetIndex, 0, moved);

    setBestSellersList(updated);
    setDraggedIndex(null);
    await saveBestSellersOrder(updated);
  };

  const handleEditClick = (dress) => {
    setEditingDress(dress);
    setNewCode(dress.code || '');
    setNewName(dress.name);
    setNewNameAr(dress.name_ar || dress.name || '');
    setNewDescription(dress.description || '');
    setNewDescriptionAr(dress.description_ar || dress.description || '');
    setNewFabric(dress.fabric || 'Satin');
    setNewFabricAr(dress.fabric_ar || 'ساتان');
    const desObj = typeof dress.designer === 'object' ? dress.designer : null;
    let rawDesEn = desObj?.name || (typeof dress.designer === 'string' ? dress.designer : '');
    let rawDesAr = desObj?.name_ar || desObj?.name || (typeof dress.designer === 'string' ? dress.designer : '');
    if (/^isbridal$/i.test(rawDesEn.trim()) || rawDesEn.toLowerCase().includes('isbridal')) {
      rawDesEn = 'Esraa El Qsas';
      if (!rawDesAr || /^isbridal$/i.test(rawDesAr.trim()) || rawDesAr.toLowerCase().includes('isbridal')) {
        rawDesAr = 'اسراء القصاص';
      }
    }
    setNewDesigner(rawDesEn);
    setNewDesignerAr(rawDesAr);
    setNewPurchasePrice(dress.purchase_price ? dress.purchase_price.toString() : '');
    setNewPurchaseDate(dress.purchase_date ? dress.purchase_date.toString().substring(0, 10) : '');
    setNewRentalCost(dress.rental_price ? dress.rental_price.toString() : '');
    setNewTryingFee(dress.trying_fee ? dress.trying_fee.toString() : '');
    setNewSize(dress.size || '');
    setNewWeightFrom(dress.weight_from !== null && dress.weight_from !== undefined ? dress.weight_from.toString() : '');
    setNewWeightTo(dress.weight_to !== null && dress.weight_to !== undefined ? dress.weight_to.toString() : '');
    setNewColor(dress.color || 'White');
    setNewColorAr(dress.color_ar || dress.color || 'أوف وايت');
    setNewNewCollection(dress.new_collection === true || dress.new_collection === 1 || dress.new_collection === '1');
    setIsWebsiteVisible(dress.is_website_visible !== false && dress.is_website_visible !== 0);
    setAwaitingReceipt(Boolean(dress.awaiting_receipt));
    setExpectedReceiptDate(dress.expected_receipt_date ? dress.expected_receipt_date.toString().substring(0, 10) : '');
    setIsBestSeller(dress.is_best_seller === true || dress.is_best_seller === 1 || dress.is_best_seller === '1');
    setSelectedCategoryId(dress.category_id ? dress.category_id.toString() : '');
    setSelectedCollectionId(dress.collection_id ? dress.collection_id.toString() : '');
    setIsAddingNewCategory(false);
    setNewCategoryName('');

    if (dress.accessories && dress.accessories.length > 0) {
      setAccessories(dress.accessories.map((a) => a.name));
    } else {
      setAccessories(['']);
    }

    // Prepopulate images
    if (dress.images && dress.images.length > 0) {
      setImagePreviewUrls(dress.images.map((img) => ({
        id: img.id,
        url: getStorageUrl(img.image_path),
        isExisting: true,
        path: img.image_path
      })).filter((item) => Boolean(item.url)));
    } else {
      setImagePreviewUrls([]);
    }
    setDressImages([]);

    setIsModalOpen(true);
  };

  // Opened from the manufacturing page (?edit=ID) to complete a newly created dress
  const [searchParams, setSearchParams] = useSearchParams();
  const editParam = searchParams.get('edit');
  useEffect(() => {
    if (!editParam) return;
    apiClient.get(`/dresses/${editParam}`)
      .then((dress) => { if (dress?.id) handleEditClick(dress); })
      .catch(() => {})
      .finally(() => setSearchParams({}, { replace: true }));
  }, [editParam]);

  const handleDeleteSubmit = async () => {
    if (!deleteConfirm) return;
    try {
      await apiClient.delete(`/dresses/${deleteConfirm.id}`);
      fetchDresses();
    } catch (e) {
      console.error('Failed to delete dress:', e);
    }
    setDeleteConfirm(null);
  };



  const handleAutoTranslateName = async () => {
    if (newName.trim()) {
      setIsTranslating(true);
      const translated = await autoTranslateText(newName, 'en', 'ar');
      setNewNameAr(translated);
      setIsTranslating(false);
    } else if (newNameAr.trim()) {
      setIsTranslating(true);
      const translated = await autoTranslateText(newNameAr, 'ar', 'en');
      setNewName(translated);
      setIsTranslating(false);
    }
  };

  const handleAutoTranslateDesc = async () => {
    if (newDescription.trim()) {
      setIsTranslating(true);
      const translated = await autoTranslateText(newDescription, 'en', 'ar');
      setNewDescriptionAr(translated);
      setIsTranslating(false);
    } else if (newDescriptionAr.trim()) {
      setIsTranslating(true);
      const translated = await autoTranslateText(newDescriptionAr, 'ar', 'en');
      setNewDescription(translated);
      setIsTranslating(false);
    }
  };

  const handleAutoTranslateDesigner = async () => {
    if (newDesigner.trim()) {
      setIsTranslating(true);
      const translated = await autoTranslateText(newDesigner, 'en', 'ar');
      setNewDesignerAr(translated);
      setIsTranslating(false);
    } else if (newDesignerAr.trim()) {
      setIsTranslating(true);
      const translated = await autoTranslateText(newDesignerAr, 'ar', 'en');
      setNewDesigner(translated);
      setIsTranslating(false);
    }
  };

  const handleAutoTranslateColor = async () => {
    if (newColor.trim()) {
      setIsTranslating(true);
      const translated = await autoTranslateText(newColor, 'en', 'ar');
      setNewColorAr(translated);
      setIsTranslating(false);
    } else if (newColorAr.trim()) {
      setIsTranslating(true);
      const translated = await autoTranslateText(newColorAr, 'ar', 'en');
      setNewColor(translated);
      setIsTranslating(false);
    }
  };

  const handleStageAction = async (dressId, action) => {
    try {
      await apiClient.put(`/dresses/${dressId}/stage-action`, { action });
      fetchDresses();
    } catch (e) {
      console.error('Failed dress stage action:', e);
    }
  };

  const getActionsForDress = (dress) => {
    // Not in the shop yet: no booking actions until it is received (from the dress purchase on the finance page)
    if (dress.awaiting_receipt) return [];
    switch (dress.current_stage) {
      case 'ready':
        return [
        { label: 'حجز الفستان', action: 'mark_booked', color: 'bg-blue-600 hover:bg-blue-700' }];

      case 'booked':
        if (dress.status === 'out') {
          return [
          { label: 'إرجاع الفستان', action: 'mark_ready', color: 'bg-emerald-600 hover:bg-emerald-700' }];

        }
        return [
        { label: 'تسليم للعميلة', action: 'mark_out', color: 'bg-amber-600 hover:bg-amber-700' },
        { label: 'إلغاء الحجز', action: 'cancel_booking', color: 'bg-slate-500 hover:bg-slate-600' }];

      default:
        return [];
    }
  };

  const filteredDresses = dressesList.filter((d) => {
    const designerName = typeof d.designer === 'object' ? d.designer?.name : d.designer;
    const q = searchQuery.toLowerCase().trim();
    return (
      d.name?.toLowerCase().includes(q) ||
      d.name_ar?.toLowerCase().includes(q) ||
      d.code?.toLowerCase().includes(q) ||
      (designerName && designerName.toLowerCase().includes(q))
    );
  }).sort((a, b) => String(a.code || '').localeCompare(String(b.code || ''), undefined, { numeric: true, sensitivity: 'base' }));

  const getStageLabel = (stage) => {
    return DRESS_STAGES.find((s) => s.id === stage)?.label || stage;
  };

  const getStageColor = (stage) => {
    return DRESS_STAGES.find((s) => s.id === stage)?.color || 'text-slate-500 bg-slate-50 border-slate-100';
  };

  // Image / Media Upload Field Change
  const handleImageSelect = (e) => {
    const files = Array.from(e.target.files || []);
    const remaining = 4 - imagePreviewUrls.length;
    const toAdd = files.slice(0, remaining);
    setDressImages((prev) => [...prev, ...toAdd]);
    const newItems = toAdd.map((f) => ({
      url: URL.createObjectURL(f),
      file: f,
      isExisting: false,
      isVideo: f.type.startsWith('video/')
    }));
    setImagePreviewUrls((prev) => [...prev, ...newItems]);
  };

  const handleRemoveImage = async (idx) => {
    const item = imagePreviewUrls[idx];
    if (item && item.isExisting && item.id && editingDress?.id) {
      try {
        await apiClient.delete(`/dresses/${editingDress.id}/images/${item.id}`);
      } catch (err) {
        console.error('Failed to delete media from server:', err);
        toast.error('تعذر حذف الوسائط من الخادم. يرجى المحاولة مرة أخرى.');
        return;
      }
    } else if (item && !item.isExisting && item.file) {
      setDressImages((prev) => prev.filter((f) => f !== item.file));
    }
    setImagePreviewUrls((prev) => prev.filter((_, i) => i !== idx));
  };

  // Accessories Helpers
  const handleAddAccessory = () => setAccessories([...accessories, '']);
  const handleRemoveAccessory = (idx) => setAccessories(accessories.filter((_, i) => i !== idx));
  const handleAccessoryChange = (idx, val) => {
    setAccessories(accessories.map((item, i) => i === idx ? val : item));
  };

  return (
    <div className="p-4 sm:p-6 md:p-8 space-y-4 sm:space-y-6 flex flex-col min-h-full overflow-y-auto bg-slate-50/50 text-right" dir="rtl">
      {/* Header Row */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 flex-shrink-0">
        <div>
          <h1 className="text-lg sm:text-xl font-extrabold text-slate-800">إدارة كتالوج الفساتين</h1>
          <p className="text-xs text-slate-400 font-bold mt-0.5">تتبع الفساتين، فترات حجزها، وصيانتها وحالتها التشغيلية</p>
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 sm:gap-3 w-full sm:w-auto">
          <div className="relative w-full sm:w-56">
            <input
              type="text"
              placeholder="بحث في الكتالوج..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-4 pr-10 py-2 bg-white border border-slate-100 rounded-2xl text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 transition-all placeholder:text-slate-400 text-slate-700 shadow-sm" />
            
            <Search className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400" size={14} />
          </div>
          <button
            onClick={() => {resetForm();setEditingDress(null);setIsModalOpen(true);}}
            className="flex items-center justify-center gap-2 px-4 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-2xl transition-all duration-300 text-xs font-bold shadow-md shadow-indigo-600/10 active:scale-95 cursor-pointer w-full sm:w-auto">
            
            <Plus size={16} />
            <span>إضافة فستان جديد</span>
          </button>
        </div>
      </div>

      {/* Dresses Container */}
      <div className="flex-1 bg-white rounded-3xl p-5 border border-slate-100 flex flex-col overflow-hidden shadow-sm">
        {/* Navigation Tabs Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4 pb-3 border-b border-slate-100 flex-shrink-0">
          <div className="flex items-center gap-2">
            <button
              onClick={() => setActiveTab('all')}
              className={`flex items-center gap-2 px-4 py-2 rounded-2xl text-xs font-black transition-all cursor-pointer ${
                activeTab === 'all'
                  ? 'bg-indigo-600 text-white shadow-md shadow-indigo-600/20'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200/70'
              }`}
            >
              <span>كتالوج الفساتين</span>
              <span className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold ${activeTab === 'all' ? 'bg-white/20 text-white' : 'bg-white text-slate-700'}`}>
                {paginationMeta.total || filteredDresses.length}
              </span>
            </button>

            <button
              onClick={() => {
                setActiveTab('best_sellers');
                fetchBestSellers();
              }}
              className={`flex items-center gap-2 px-4 py-2 rounded-2xl text-xs font-black transition-all cursor-pointer ${
                activeTab === 'best_sellers'
                  ? 'bg-amber-500 text-white shadow-md shadow-amber-500/25'
                  : 'bg-amber-50 text-amber-800 hover:bg-amber-100/70 border border-amber-200/60'
              }`}
            >
              <Star size={13} className={activeTab === 'best_sellers' ? 'fill-white text-white' : 'fill-amber-500 text-amber-500'} />
              <span>ترتيب الأكثر طلباً (Best Sellers)</span>
              <span className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold ${activeTab === 'best_sellers' ? 'bg-white/20 text-white' : 'bg-amber-200/70 text-amber-900'}`}>
                {bestSellersList.length}
              </span>
            </button>
          </div>

          {activeTab === 'all' && (
            <div className="flex items-center gap-2">
              <span className="text-[11px] font-bold text-slate-500">العرض في الصفحة:</span>
              <select
                value={perPage}
                onChange={(e) => {
                  const newLimit = e.target.value;
                  setPerPage(newLimit);
                  setCurrentPage(1);
                  fetchDresses(1, newLimit);
                }}
                className="px-2.5 py-1 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-700 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
              >
                <option value="12">12 فستان</option>
                <option value="15">15 فستان</option>
                <option value="24">24 فستان</option>
                <option value="48">48 فستان</option>
                <option value="all">عرض الكل (Show All)</option>
              </select>
            </div>
          )}

          {activeTab === 'best_sellers' && (
            <div className="flex items-center gap-2">
              {isReordering && (
                <span className="text-[11px] font-bold text-amber-600 animate-pulse flex items-center gap-1">
                  <span>جاري حفظ الترتيب...</span>
                </span>
              )}
              <span className="text-[11px] font-semibold text-slate-400">
                (اسحب الفستان أو اضغط الأسهم للترتيب)
              </span>
            </div>
          )}
        </div>

        {activeTab === 'best_sellers' ? (
          <div className="flex-grow overflow-y-auto pr-1 scrollbar-thin select-none">
            {isLoadingBestSellers ? (
              <div className="flex items-center justify-center h-64">
                <p className="text-xs font-bold text-slate-400">جاري تحميل الفساتين الأكثر طلباً...</p>
              </div>
            ) : bestSellersList.length === 0 ? (
              <div className="flex flex-col items-center justify-center h-80 text-center p-6 bg-slate-50/50 rounded-2xl border border-dashed border-slate-200">
                <div className="w-14 h-14 rounded-full bg-amber-50 border border-amber-200 flex items-center justify-center text-amber-500 mb-3">
                  <Star size={28} className="fill-amber-400 text-amber-500" />
                </div>
                <h3 className="text-sm font-extrabold text-slate-700 mb-1">لا توجد فساتين محددة كـ "أكثر طلباً" بعد</h3>
                <p className="text-xs text-slate-500 max-w-md mb-4">
                  يمكنك الذهاب إلى تبويب "كتالوج الفساتين" والضغط على زر (إضافة للأكثر طلباً ★) لأي فستان لإضافته هنا وترتيبه.
                </p>
                <button
                  type="button"
                  onClick={() => setActiveTab('all')}
                  className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold transition-all shadow-sm cursor-pointer"
                >
                  الذهاب إلى كتالوج الفساتين
                </button>
              </div>
            ) : (
              <div className="space-y-3 pb-4">
                <div className="p-3.5 bg-amber-50/70 border border-amber-200/70 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-amber-900 font-bold">
                  <div className="flex items-center gap-2">
                    <Sparkles size={16} className="text-amber-500 flex-shrink-0" />
                    <span>اسحب الفساتين لإعادة ترتيبها يدوياً، أو استخدم أزرار ⬆️ ⬇️. يتم حفظ الترتيب تلقائياً وينعكس فوراً على الموقع الإلكتروني.</span>
                  </div>
                  <span className="bg-amber-200/80 text-amber-950 px-2.5 py-1 rounded-full text-[11px] font-black self-start sm:self-auto flex-shrink-0">
                    {bestSellersList.length} فستان
                  </span>
                </div>

                <div className="space-y-2">
                  {bestSellersList.map((dress, index) => {
                    const firstMedia = dress.images?.[0]?.image_path ? dress.images[0].image_path : null;
                    const mediaUrl = firstMedia ? getStorageUrl(firstMedia) : null;
                    const isVideo = firstMedia && /\.(mp4|mov|webm|avi)$/i.test(firstMedia);

                    return (
                      <div
                        key={dress.id}
                        draggable
                        onDragStart={(e) => handleDragStart(e, index)}
                        onDragOver={(e) => handleDragOver(e, index)}
                        onDrop={(e) => handleDrop(e, index)}
                        className={`flex items-center justify-between p-3.5 bg-white border rounded-2xl transition-all shadow-xs ${
                          draggedIndex === index
                            ? 'opacity-40 border-dashed border-amber-400 scale-[0.99]'
                            : 'border-slate-200/80 hover:border-amber-300 hover:shadow-sm'
                        }`}
                      >
                        {/* Drag Handle + Rank + Media + Dress Details */}
                        <div className="flex items-center gap-3 min-w-0">
                          {/* Drag handle */}
                          <div className="cursor-grab active:cursor-grabbing text-slate-400 hover:text-amber-600 p-1 flex-shrink-0">
                            <GripVertical size={18} />
                          </div>

                          {/* Rank Badge */}
                          <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-amber-400 to-amber-600 text-white font-black text-xs flex items-center justify-center shadow-xs flex-shrink-0">
                            #{index + 1}
                          </div>

                          {/* Media Thumbnail */}
                          <div className="w-14 h-14 rounded-xl overflow-hidden bg-slate-100 border border-slate-200 flex-shrink-0">
                            {mediaUrl ? (
                              isVideo ? (
                                <video src={mediaUrl} className="w-full h-full object-cover" muted />
                              ) : (
                                <img src={mediaUrl} alt={dress.name} className="w-full h-full object-cover" />
                              )
                            ) : (
                              <div className="w-full h-full flex items-center justify-center text-slate-300">
                                <Sparkles size={16} />
                              </div>
                            )}
                          </div>

                          {/* Info */}
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <h4 className="text-xs font-black text-slate-800 truncate">{dress.name}</h4>
                              {dress.name_ar && dress.name_ar !== dress.name && (
                                <span className="text-[10px] font-semibold text-slate-400 truncate">({dress.name_ar})</span>
                              )}
                              {dress.code && (
                                <span className="text-[9px] font-bold text-indigo-600 bg-indigo-50 border border-indigo-100 px-1.5 py-0.5 rounded-md flex-shrink-0">
                                  #{dress.code}
                                </span>
                              )}
                            </div>
                            <div className="flex flex-wrap items-center gap-3 text-[10px] font-bold text-slate-500 mt-1">
                              {dress.category?.name && (
                                <span className="bg-slate-100 px-2 py-0.5 rounded-md text-slate-600">
                                  {dress.category.name}
                                </span>
                              )}
                              <span>سعر الإيجار: {dress.rental_price ? `${Number(dress.rental_price).toLocaleString()} ج.م` : 'غير محدد'}</span>
                              <span className={dress.is_website_visible ? 'text-emerald-600' : 'text-slate-400'}>
                                {dress.is_website_visible ? '🌐 معروض بالموقع' : '👁️ مخفي'}
                              </span>
                            </div>
                          </div>
                        </div>

                        {/* Reorder Buttons & Remove Button */}
                        <div className="flex items-center gap-1.5 flex-shrink-0 mr-2">
                          <button
                            type="button"
                            onClick={() => handleMoveUp(index)}
                            disabled={index === 0}
                            className="p-2 bg-slate-100 hover:bg-amber-100 hover:text-amber-700 text-slate-600 rounded-xl transition-all disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer"
                            title="تحريك لأعلى"
                          >
                            <ArrowUp size={15} />
                          </button>

                          <button
                            type="button"
                            onClick={() => handleMoveDown(index)}
                            disabled={index === bestSellersList.length - 1}
                            className="p-2 bg-slate-100 hover:bg-amber-100 hover:text-amber-700 text-slate-600 rounded-xl transition-all disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer"
                            title="تحريك لأسفل"
                          >
                            <ArrowDown size={15} />
                          </button>

                          <button
                            type="button"
                            onClick={() => handleToggleBestSeller(dress)}
                            className="p-2 bg-rose-50 hover:bg-rose-100 text-rose-600 rounded-xl transition-all cursor-pointer text-xs font-bold flex items-center gap-1"
                            title="إزالة من قائمة الأكثر طلباً"
                          >
                            <X size={14} />
                            <span className="hidden sm:inline">إزالة</span>
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        ) : (
          <>

        <div className="flex-grow overflow-y-auto pr-1 scrollbar-thin select-none">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4 p-1 animate-fade-in">
            {filteredDresses.map((dress) => {
              const actions = getActionsForDress(dress);
              const firstMedia = dress.images?.[0]?.image_path ? dress.images[0].image_path : null;
              const mediaUrl = firstMedia ? getStorageUrl(firstMedia) : null;
              const isVideo = firstMedia && /\.(mp4|mov|webm|avi)$/i.test(firstMedia);

              return (
                <div
                  key={dress.id}
                  className="bg-white rounded-2xl border border-slate-150 p-4 shadow-[0_4px_20px_rgba(0,0,0,0.02)] flex flex-col justify-between hover:shadow-md transition-all relative group text-right">
                  
                  <div>
                    {/* Image / Video with Trying Fee Badge */}
                    <div className="relative w-full h-36 rounded-xl overflow-hidden bg-slate-50 border border-slate-100 mb-3 flex-shrink-0">
                      {mediaUrl ? (
                        isVideo ? (
                          <video src={mediaUrl} className="w-full h-full object-cover" muted loop autoPlay playsInline />
                        ) : (
                          <img src={mediaUrl} alt={dress.name} className="w-full h-full object-cover" />
                        )
                      ) : (
                        <div className="w-full h-full flex items-center justify-center">
                          <Sparkles size={24} className="text-slate-300" />
                        </div>
                      )}
                      {/* Top Right Badges & Controls: Best Seller + Trying Fee */}
                      <div className="absolute top-2 right-2 flex flex-col gap-1 items-end z-10">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleToggleBestSeller(dress);
                          }}
                          className={`px-2 py-0.5 rounded-full text-[8.5px] font-black shadow-sm transition-all cursor-pointer flex items-center gap-1 ${
                            dress.is_best_seller
                              ? 'bg-gradient-to-r from-amber-500 to-yellow-500 text-white ring-1 ring-white hover:from-amber-600 hover:to-yellow-600 shadow-amber-500/30'
                              : 'bg-black/50 backdrop-blur-xs text-white/90 hover:bg-black/70'
                          }`}
                          title={dress.is_best_seller ? `فستان أكثر طلباً (الترتيب: #${dress.best_seller_sort || '-'}) - انقر للإلغاء` : 'تمييز كفستان أكثر طلباً'}
                        >
                          <Star size={10} className={dress.is_best_seller ? 'fill-amber-200 text-amber-200' : 'text-slate-300'} />
                          <span>{dress.is_best_seller ? `أكثر طلباً #${dress.best_seller_sort || ''}` : 'إضافة للأكثر طلباً'}</span>
                        </button>

                        {dress.trying_fee > 0 && (
                          <div className="bg-rose-600/90 text-white text-[8px] font-black px-2 py-0.5 rounded-full shadow-xs">
                            رسوم قياس: {dress.trying_fee.toLocaleString()} ج.م
                          </div>
                        )}
                      </div>
                      {/* New Collection Badge */}
                      {(dress.new_collection === true || dress.new_collection === 1 || dress.new_collection === '1') &&
                      <div className="absolute bottom-2 right-2 bg-gradient-to-r from-amber-500 to-yellow-600 text-white text-[8px] font-black px-2 py-0.5 rounded-full shadow-sm">
                          ✨ تشكيلة جديدة
                        </div>
                      }
                      {/* Website Visibility Badge / Button */}
                      <button
                        type="button"
                        onClick={() => handleToggleWebsiteVisibility(dress)}
                        className={`absolute bottom-2 left-2 px-2 py-0.5 rounded-full text-[8px] font-black shadow-xs transition-all cursor-pointer ${
                          dress.is_website_visible !== false && dress.is_website_visible !== 0
                            ? 'bg-emerald-600/90 text-white hover:bg-emerald-700'
                            : 'bg-slate-700/80 text-slate-200 hover:bg-slate-800'
                        }`}
                        title="انقر للتغيير (معروض بالموقع / مخفي من الموقع)"
                      >
                        {dress.is_website_visible !== false && dress.is_website_visible !== 0 ? '🌐 معروض بالموقع' : '👁️ مخفي من الموقع'}
                      </button>
                      {/* Edit/Delete Overlay */}
                      <div className="absolute top-2 md:max-xl:top-1/2 md:max-xl:-translate-y-1/2 left-2 z-20 flex gap-1 lg:pointer-fine:opacity-0 group-hover:opacity-100 transition-opacity">
                        <button
                          onClick={() => handleEditClick(dress)}
                          className="p-1.5 bg-white/90 text-indigo-600 hover:bg-white rounded-lg transition-all shadow-xs cursor-pointer"
                          title="تعديل">
                          
                          <Edit3 size={12} />
                        </button>
                        <button
                          onClick={() => setDeleteConfirm({ isOpen: true, id: dress.id, title: dress.name })}
                          className="p-1.5 bg-white/90 text-rose-500 hover:bg-white rounded-lg transition-all shadow-xs cursor-pointer"
                          title="حذف">
                          
                          <Trash2 size={12} />
                        </button>
                      </div>
                    </div>

                    {/* Stage status & Code Badge */}
                    <div className="flex items-center justify-between mb-2 gap-1">
                      <div className="flex items-center gap-1.5 overflow-hidden">
                        <span className="text-[10px] font-black text-slate-800 truncate">{dress.name}</span>
                        {dress.code && (
                          <span className="text-[8px] font-bold text-indigo-600 bg-indigo-50 border border-indigo-100 px-1.5 py-0.5 rounded-md flex-shrink-0">
                            #{dress.code}
                          </span>
                        )}
                      </div>
                      {dress.awaiting_receipt ? (
                        <span className="text-[8px] font-extrabold px-2 py-0.5 rounded-full border flex-shrink-0 bg-amber-50 text-amber-700 border-amber-300">
                          في انتظار الاستلام
                        </span>
                      ) : (
                        <span className={`text-[8px] font-extrabold px-2 py-0.5 rounded-full border flex-shrink-0 ${getStageColor(dress.current_stage)}`}>
                          {getStageLabel(dress.current_stage)}
                        </span>
                      )}
                    </div>

                    {/* Details Info */}
                    <div className="grid grid-cols-2 gap-2 text-[9px] font-extrabold text-slate-500 mb-3.5">
                      <div className="flex items-center gap-1 col-span-2 text-indigo-700 bg-indigo-50/50 px-2 py-1 rounded-lg border border-indigo-100/50">
                        <Ruler size={11} className="text-indigo-500" />
                        <span>
                          الوزن: {dress.weight_from || dress.weight_to ? `${dress.weight_from || 0}kg up to ${dress.weight_to || 0}kg (من ${dress.weight_from || 0} كجم إلى ${dress.weight_to || 0} كجم)` : (dress.size || '—')}
                        </span>
                      </div>
                      <div className="flex items-center gap-1">
                        <DollarSign size={10} className="text-slate-400" />
                        <span>إيجار: {dress.rental_price ? dress.rental_price.toLocaleString() : 0} ج.م</span>
                      </div>
                      {dress.designer &&
                      <div className="text-[8.5px] text-slate-400 font-bold truncate">
                          المصمم: {typeof dress.designer === 'object' ? dress.designer.name : dress.designer}
                        </div>
                      }
                      {dress.purchase_date && (
                        <div className="flex items-center gap-1 col-span-2 text-slate-500 bg-slate-50 px-2 py-0.5 rounded-md border border-slate-100 text-[8.5px]">
                          <Calendar size={10} className="text-slate-400" />
                          <span>تاريخ الشراء للأتيليه: {dress.purchase_date.toString().substring(0, 10)}</span>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Stage Action Buttons */}
                  {actions.length > 0 &&
                  <div className="flex flex-col gap-1.5 pt-3 border-t border-slate-100">
                      {actions.map((act) =>
                    <button
                      key={act.action}
                      onClick={() => handleStageAction(dress.id, act.action)}
                      className={`w-full py-2 text-white rounded-xl text-[9px] font-black transition-all duration-300 active:scale-95 cursor-pointer shadow-xs ${act.color}`}>
                      
                          {act.label}
                        </button>
                    )}
                    </div>
                  }
                </div>);

            })}
          </div>
        </div>

        {/* Pagination Footer Controls */}
        {perPage !== 'all' && paginationMeta.lastPage > 1 && (
          <div className="flex items-center justify-between pt-3 mt-3 border-t border-slate-100 flex-shrink-0 text-xs font-bold text-slate-600">
            <div>
              عرض {paginationMeta.from || 0} - {paginationMeta.to || 0} من أصل {paginationMeta.total || 0} فستان
            </div>

            <div className="flex items-center gap-1.5">
              <button
                disabled={currentPage <= 1}
                onClick={() => {
                  const p = currentPage - 1;
                  setCurrentPage(p);
                  fetchDresses(p, perPage);
                }}
                className="p-1.5 rounded-xl border border-slate-200 hover:bg-slate-100 disabled:opacity-40 disabled:hover:bg-transparent transition-all cursor-pointer"
                title="الصفحة السابقة"
              >
                <ChevronRight size={16} />
              </button>

              <span className="px-3 py-1 bg-indigo-50 text-indigo-700 border border-indigo-100 rounded-xl font-extrabold text-xs">
                صفحة {currentPage} من {paginationMeta.lastPage}
              </span>

              <button
                disabled={currentPage >= paginationMeta.lastPage}
                onClick={() => {
                  const p = currentPage + 1;
                  setCurrentPage(p);
                  fetchDresses(p, perPage);
                }}
                className="p-1.5 rounded-xl border border-slate-200 hover:bg-slate-100 disabled:opacity-40 disabled:hover:bg-transparent transition-all cursor-pointer"
                title="الصفحة التالية"
              >
                <ChevronLeft size={16} />
              </button>
            </div>
          </div>
        )}
          </>
        )}
      </div>

      {/* Add/Edit Dress Modal */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-xs transition-opacity animate-fade-in text-slate-700">
          <div className="bg-white rounded-3xl shadow-2xl w-full max-w-xl border border-slate-100 overflow-hidden flex flex-col max-h-[90vh]">
            <div className="flex items-center justify-between p-5 border-b border-slate-100 bg-slate-50/50 flex-shrink-0">
              <h3 className="text-sm font-extrabold text-slate-800">
                {editingDress ? 'تعديل بيانات الفستان بالكتالوج' : 'إضافة فستان زفاف جديد للكتالوج'}
              </h3>
              <button
                type="button"
                onClick={() => { setIsModalOpen(false); setEditingDress(null); }}
                className="p-1 hover:bg-slate-200 rounded-lg text-slate-400 hover:text-slate-600 transition-colors cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            <form onSubmit={handleAddDressSubmit} className="flex flex-col flex-grow overflow-hidden text-right">
              <div className="p-6 space-y-4 overflow-y-auto flex-grow scrollbar-thin">
                {/* Dress Code + Category & Collection Selector */}
                <div className="space-y-3">
                  <div className="space-y-1">
                    <label className="text-xs font-extrabold text-slate-600 block">كود الفستان (Dress Code)</label>
                    <input
                      type="text"
                      placeholder="مثال: DR-101 أو SOPHIA-01"
                      value={newCode}
                      onChange={(e) => {
                        setNewCode(e.target.value);
                        if (codeError) setCodeError('');
                      }}
                      className={`w-full px-4 py-2.5 bg-slate-50 border rounded-2xl text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-indigo-500/20 text-slate-700 ${
                        codeError ? 'border-rose-500 bg-rose-50/20 focus:border-rose-500 ring-rose-500/20' : 'border-slate-100 focus:border-indigo-500'
                      }`}
                    />
                    {codeError && (
                      <p className="text-[11px] font-extrabold text-rose-600 mt-1 flex items-center gap-1">
                        ⚠️ {codeError}
                      </p>
                    )}
                  </div>

                  <div className="grid grid-cols-2 gap-4">
                    <div className="space-y-1">
                      <label className="text-xs font-extrabold text-slate-600 block">التصنيف</label>
                      <div className="flex items-center gap-2">
                        {!isAddingNewCategory ? (
                          <>
                            <select
                              value={selectedCategoryId}
                              onChange={(e) => setSelectedCategoryId(e.target.value)}
                              className="flex-grow px-3 py-2.5 bg-slate-50 border border-slate-100 rounded-2xl text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 text-slate-700"
                            >
                              {categories.map((c) => (
                                <option key={c.id} value={c.id}>{c.name} {c.name_ar ? `(${c.name_ar})` : ''}</option>
                              ))}
                            </select>
                            {selectedCategoryId && (
                              <button
                                type="button"
                                onClick={() => handleDeleteCategory(selectedCategoryId)}
                                className="p-2.5 bg-rose-50 border border-rose-100 text-rose-500 hover:bg-rose-100 rounded-2xl transition-all cursor-pointer flex-shrink-0"
                                title="حذف هذا التصنيف"
                              >
                                <Trash2 size={13} />
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => setIsAddingNewCategory(true)}
                              className="px-3 py-2.5 bg-indigo-50 border border-indigo-150 text-indigo-600 rounded-2xl text-[10px] font-bold hover:bg-indigo-100/50 transition-all flex-shrink-0 cursor-pointer"
                            >
                              جديد+
                            </button>
                          </>
                        ) : (
                          <div className="w-full space-y-2 bg-indigo-50/40 p-2.5 rounded-2xl border border-indigo-100/70">
                            <div className="flex items-center gap-2">
                              <input
                                type="text"
                                required
                                placeholder="اسم التصنيف الجديد"
                                value={newCategoryName}
                                onChange={(e) => setNewCategoryName(e.target.value)}
                                className="flex-grow px-3.5 py-2 bg-white border border-slate-200 rounded-xl text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 text-slate-700"
                              />
                              <button
                                type="button"
                                onClick={() => { setIsAddingNewCategory(false); setNewCategoryName(''); setNewCategoryImageFile(null); setNewCategoryImagePreview(''); }}
                                className="px-3 py-2 bg-white border border-slate-200 text-slate-600 rounded-xl text-[10px] font-bold hover:bg-slate-50 transition-all flex-shrink-0 cursor-pointer"
                              >
                                إلغاء
                              </button>
                            </div>

                            <div className="flex items-center gap-2 pt-1">
                              {newCategoryImagePreview && (
                                <img src={newCategoryImagePreview} alt="Category preview" className="w-9 h-9 rounded-lg object-cover border border-indigo-200 flex-shrink-0" />
                              )}
                              <label className="text-[10px] font-extrabold text-indigo-700 bg-white border border-indigo-200 hover:bg-indigo-50 px-2.5 py-1.5 rounded-xl cursor-pointer transition-all">
                                📷 {newCategoryImageFile ? 'تغيير صورة التصنيف' : 'اختيار صورة للتصنيف'}
                                <input
                                  type="file"
                                  accept="image/*"
                                  onChange={(e) => {
                                    if (e.target.files?.[0]) {
                                      setNewCategoryImageFile(e.target.files[0]);
                                      setNewCategoryImagePreview(URL.createObjectURL(e.target.files[0]));
                                    }
                                  }}
                                  className="hidden"
                                />
                              </label>
                            </div>
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="space-y-1">
                      <label className="text-xs font-extrabold text-slate-600 block">التشكيلة (Collection)</label>
                      <select
                        value={selectedCollectionId}
                        onChange={(e) => setSelectedCollectionId(e.target.value)}
                        className="w-full px-4 py-2.5 bg-slate-50 border border-slate-100 rounded-2xl text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 text-slate-700"
                      >
                        <option value="">بدون تشكيلة</option>
                        {collections.map((col) => (
                          <option key={col.id} value={col.id}>{col.name} {col.name_ar ? `(${col.name_ar})` : ''}</option>
                        ))}
                      </select>
                    </div>
                  </div>
                </div>

                {/* Dress Name Fields (EN & AR) + Auto-Translate */}
                <div className="grid grid-cols-2 gap-4 bg-slate-50/70 p-3 rounded-2xl border border-slate-100 relative">
                  <div className="space-y-1">
                    <div className="flex justify-between items-center">
                      <label className="text-xs font-extrabold text-slate-600">Dress Name (English)</label>
                    </div>
                    <input
                      type="text"
                      required
                      placeholder="e.g. Celestial Rose"
                      value={newName}
                      onChange={(e) => setNewName(e.target.value)}
                      className="w-full px-4 py-2.5 bg-white border border-slate-200 rounded-2xl text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 text-slate-700"
                    />
                  </div>

                  <div className="space-y-1">
                    <div className="flex justify-between items-center">
                      <label className="text-xs font-extrabold text-slate-600">اسم الفستان (بالعربية)</label>
                      <button
                        type="button"
                        onClick={handleAutoTranslateName}
                        disabled={isTranslating}
                        className="text-[10px] text-indigo-600 font-extrabold flex items-center gap-1 hover:underline cursor-pointer"
                      >
                        <Languages size={12} />
                        <span>{isTranslating ? 'جاري الترجمة...' : 'ترجمة تلقائية ⚡'}</span>
                      </button>
                    </div>
                    <input
                      type="text"
                      placeholder="مثال: سليستيال روز"
                      value={newNameAr}
                      onChange={(e) => setNewNameAr(e.target.value)}
                      className="w-full px-4 py-2.5 bg-white border border-slate-200 rounded-2xl text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 text-slate-700"
                    />
                  </div>
                </div>

                {/* Description Fields (EN & AR) */}
                <div className="grid grid-cols-2 gap-4 bg-slate-50/70 p-3 rounded-2xl border border-slate-100">
                  <div className="space-y-1">
                    <label className="text-xs font-extrabold text-slate-600">Description (English)</label>
                    <textarea
                      rows={2}
                      placeholder="e.g. A-line wedding gown with rose gold embroidery"
                      value={newDescription}
                      onChange={(e) => setNewDescription(e.target.value)}
                      className="w-full px-4 py-2 bg-white border border-slate-200 rounded-2xl text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 text-slate-700 resize-none"
                    />
                  </div>

                  <div className="space-y-1">
                    <div className="flex justify-between items-center">
                      <label className="text-xs font-extrabold text-slate-600">الوصف (بالعربية)</label>
                      <button
                        type="button"
                        onClick={handleAutoTranslateDesc}
                        disabled={isTranslating}
                        className="text-[10px] text-indigo-600 font-extrabold flex items-center gap-1 hover:underline cursor-pointer"
                      >
                        <Languages size={12} />
                        <span>{isTranslating ? 'جاري الترجمة...' : 'ترجمة تلقائية ⚡'}</span>
                      </button>
                    </div>
                    <textarea
                      rows={2}
                      placeholder="مثال: فستان بقصة A وتطريز ذهبي وردي فاخر"
                      value={newDescriptionAr}
                      onChange={(e) => setNewDescriptionAr(e.target.value)}
                      className="w-full px-4 py-2 bg-white border border-slate-200 rounded-2xl text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 text-slate-700 resize-none"
                    />
                  </div>
                </div>

                {/* Designer Fields (EN & AR) + Auto-Translate */}
                <div className="grid grid-cols-2 gap-4 bg-slate-50/70 p-3 rounded-2xl border border-slate-100 relative">
                  <div className="space-y-1">
                    <label className="text-xs font-extrabold text-slate-600">Designer Name (English)</label>
                    <input
                      type="text"
                      placeholder="e.g. Monique Lhuillier"
                      value={newDesigner}
                      onChange={(e) => setNewDesigner(e.target.value)}
                      className="w-full px-4 py-2.5 bg-white border border-slate-200 rounded-2xl text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 text-slate-700"
                    />
                  </div>

                  <div className="space-y-1">
                    <div className="flex justify-between items-center">
                      <label className="text-xs font-extrabold text-slate-600">اسم المصمم (بالعربية)</label>
                      <button
                        type="button"
                        onClick={handleAutoTranslateDesigner}
                        disabled={isTranslating}
                        className="text-[10px] text-indigo-600 font-extrabold flex items-center gap-1 hover:underline cursor-pointer"
                      >
                        <Languages size={12} />
                        <span>{isTranslating ? 'جاري الترجمة...' : 'ترجمة تلقائية ⚡'}</span>
                      </button>
                    </div>
                    <input
                      type="text"
                      placeholder="مثال: إسراء القصاص / زهير مراد"
                      value={newDesignerAr}
                      onChange={(e) => setNewDesignerAr(e.target.value)}
                      className="w-full px-4 py-2.5 bg-white border border-slate-200 rounded-2xl text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 text-slate-700"
                    />
                  </div>
                </div>

                {/* Weight Range */}
                <div className="space-y-1">
                  <label className="text-xs font-extrabold text-slate-600 block">الوزن المناسب للفستان</label>
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="number"
                      placeholder="الوزن من (كجم)"
                      value={newWeightFrom}
                      onChange={(e) => setNewWeightFrom(e.target.value)}
                      className="w-full px-3 py-2.5 bg-slate-50 border border-slate-100 rounded-2xl text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 text-slate-700"
                    />
                    <input
                      type="number"
                      placeholder="إلى وزن (كجم)"
                      value={newWeightTo}
                      onChange={(e) => setNewWeightTo(e.target.value)}
                      className="w-full px-3 py-2.5 bg-slate-50 border border-slate-100 rounded-2xl text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 text-slate-700"
                    />
                  </div>
                </div>

                {/* Color Fields (EN & AR) + Auto-Translate */}
                <div className="grid grid-cols-2 gap-4 bg-slate-50/70 p-3 rounded-2xl border border-slate-100 relative">
                  <div className="space-y-1">
                    <label className="text-xs font-extrabold text-slate-600">Color (English)</label>
                    <input
                      type="text"
                      placeholder="e.g. Off White, Champagne"
                      value={newColor}
                      onChange={(e) => setNewColor(e.target.value)}
                      className="w-full px-4 py-2.5 bg-white border border-slate-200 rounded-2xl text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 text-slate-700"
                    />
                  </div>

                  <div className="space-y-1">
                    <div className="flex justify-between items-center">
                      <label className="text-xs font-extrabold text-slate-600">اللون (بالعربية)</label>
                      <button
                        type="button"
                        onClick={handleAutoTranslateColor}
                        disabled={isTranslating}
                        className="text-[10px] text-indigo-600 font-extrabold flex items-center gap-1 hover:underline cursor-pointer"
                      >
                        <Languages size={12} />
                        <span>{isTranslating ? 'جاري الترجمة...' : 'ترجمة تلقائية ⚡'}</span>
                      </button>
                    </div>
                    <input
                      type="text"
                      placeholder="مثال: أوف وايت / شامبين"
                      value={newColorAr}
                      onChange={(e) => setNewColorAr(e.target.value)}
                      className="w-full px-4 py-2.5 bg-white border border-slate-200 rounded-2xl text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 text-slate-700"
                    />
                  </div>
                </div>

                {/* Fabric Fields (EN & AR) */}
                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-1">
                    <label className="text-xs font-extrabold text-slate-600">Fabric (English)</label>
                    <input
                      type="text"
                      placeholder="e.g. Satin, Tulle, Silk"
                      value={newFabric}
                      onChange={(e) => setNewFabric(e.target.value)}
                      className="w-full px-4 py-2.5 bg-slate-50 border border-slate-100 rounded-2xl text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 text-slate-700"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-extrabold text-slate-600">القماش (بالعربية)</label>
                    <input
                      type="text"
                      placeholder="مثال: ساتان، تول، حرير"
                      value={newFabricAr}
                      onChange={(e) => setNewFabricAr(e.target.value)}
                      className="w-full px-4 py-2.5 bg-slate-50 border border-slate-100 rounded-2xl text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 text-slate-700"
                    />
                  </div>
                </div>

                {/* Prices, Date & Fees */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 bg-slate-50/70 p-3.5 rounded-2xl border border-slate-100">
                  <div className="space-y-1">
                    <label className="text-xs font-extrabold text-slate-600 block">تكلفة الشراء</label>
                    <input
                      type="text"
                      placeholder="15000"
                      value={newPurchasePrice}
                      onChange={(e) => setNewPurchasePrice(e.target.value)}
                      disabled={purchaseLocked}
                      className="w-full px-3.5 py-2.5 bg-white border border-slate-200 rounded-2xl text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 text-slate-700 disabled:bg-slate-100 disabled:text-slate-500"
                    />
                    {purchaseLocked && <p className="text-[10px] font-bold text-violet-600">بتتعدل من مشتريات الفساتين في المالية</p>}
                  </div>

                  <div className="space-y-1">
                    <label className="text-xs font-extrabold text-slate-600 block">تاريخ الشراء (لـ الأتيليه)</label>
                    <input
                      type="date"
                      value={newPurchaseDate}
                      onChange={(e) => setNewPurchaseDate(e.target.value)}
                      disabled={purchaseLocked}
                      className="w-full px-3.5 py-2.5 bg-white border border-slate-200 rounded-2xl text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 text-slate-700 disabled:bg-slate-100 disabled:text-slate-500"
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="text-xs font-extrabold text-slate-600 block">تكلفة الإيجار</label>
                    <input
                      type="text"
                      placeholder="3500"
                      value={newRentalCost}
                      onChange={(e) => setNewRentalCost(e.target.value)}
                      className="w-full px-3.5 py-2.5 bg-white border border-slate-200 rounded-2xl text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 text-slate-700"
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="text-xs font-extrabold text-slate-600 block">رسوم التجربة</label>
                    <input
                      type="text"
                      placeholder="500"
                      value={newTryingFee}
                      onChange={(e) => setNewTryingFee(e.target.value)}
                      className="w-full px-3.5 py-2.5 bg-white border border-slate-200 rounded-2xl text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 text-slate-700"
                    />
                  </div>
                </div>

                {/* New Collection, Website Visibility & Best Seller Checkboxes */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-right">
                  <div className="flex items-center gap-2 py-1 bg-amber-50/50 p-3 rounded-2xl border border-amber-100/60">
                    <input
                      type="checkbox"
                      id="new_collection"
                      checked={newNewCollection}
                      onChange={(e) => setNewNewCollection(e.target.checked)}
                      className="w-4 h-4 text-indigo-600 border-slate-300 rounded focus:ring-indigo-500 cursor-pointer"
                    />
                    <label htmlFor="new_collection" className="text-xs font-extrabold text-slate-700 cursor-pointer select-none">
                      ✨ تشكيلة جديدة
                    </label>
                  </div>

                  <div className="flex items-center gap-2 py-1 bg-emerald-50/50 p-3 rounded-2xl border border-emerald-100/60">
                    <input
                      type="checkbox"
                      id="is_website_visible"
                      checked={isWebsiteVisible}
                      onChange={(e) => setIsWebsiteVisible(e.target.checked)}
                      className="w-4 h-4 text-emerald-600 border-slate-300 rounded focus:ring-emerald-500 cursor-pointer"
                    />
                    <label htmlFor="is_website_visible" className="text-xs font-extrabold text-slate-700 cursor-pointer select-none">
                      🌐 معروض بالموقع
                    </label>
                  </div>

                  <div className="flex items-center gap-2 py-1 bg-gradient-to-r from-amber-50 to-yellow-50 p-3 rounded-2xl border border-amber-200/80">
                    <input
                      type="checkbox"
                      id="is_best_seller"
                      checked={isBestSeller}
                      onChange={(e) => setIsBestSeller(e.target.checked)}
                      className="w-4 h-4 text-amber-600 border-slate-300 rounded focus:ring-amber-500 cursor-pointer"
                    />
                    <label htmlFor="is_best_seller" className="text-xs font-extrabold text-amber-900 cursor-pointer select-none flex items-center gap-1">
                      <span>⭐ الأكثر طلباً</span>
                    </label>
                  </div>
                </div>

                {/* Bought but not received yet */}
                <div className="p-3 bg-sky-50/70 border border-sky-100 rounded-2xl space-y-2.5 text-right">
                  <div className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      id="awaiting_receipt"
                      checked={awaitingReceipt}
                      onChange={(e) => setAwaitingReceipt(e.target.checked)}
                      className="w-4 h-4 text-sky-600 border-slate-300 rounded focus:ring-sky-500 cursor-pointer"
                    />
                    <label htmlFor="awaiting_receipt" className="text-xs font-extrabold text-slate-700 cursor-pointer select-none">
                      📦 الفستان لسه ما اتسلمش للمحل
                    </label>
                  </div>
                  <p className="text-[10px] font-bold text-slate-500">
                    مش هيظهر في الحجز ولا الموقع ولا الإحصائيات لحد ما يتسجل استلامه. بيانات الشراء والدفعات من صفحة المالية.
                  </p>
                  {awaitingReceipt && (
                    <div className="space-y-1">
                      <label htmlFor="expected_receipt_date" className="text-xs font-extrabold text-slate-600 block">تاريخ الاستلام المتوقع</label>
                      <input
                        type="date"
                        id="expected_receipt_date"
                        required
                        value={expectedReceiptDate}
                        onChange={(e) => setExpectedReceiptDate(e.target.value)}
                        className="w-full px-3.5 py-2.5 bg-white border border-slate-200 rounded-2xl text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 text-slate-700"
                      />
                    </div>
                  )}
                </div>

                {/* Dynamic Accessories Section */}
                <div className="space-y-2 text-right">
                  <label className="text-xs font-extrabold text-slate-600 block">الإكسسوارات والملحقات</label>
                  <div className="space-y-2">
                    {accessories.map((acc, idx) => (
                      <div key={idx} className="flex items-center gap-2">
                        <input
                          type="text"
                          placeholder="مثال: طرحة طويلة مطرزة"
                          value={acc}
                          onChange={(e) => handleAccessoryChange(idx, e.target.value)}
                          className="flex-grow px-4 py-2.5 bg-slate-50 border border-slate-100 rounded-2xl text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 text-slate-700"
                        />
                        {accessories.length > 1 && (
                          <button
                            type="button"
                            onClick={() => handleRemoveAccessory(idx)}
                            className="p-2.5 bg-rose-50 border border-rose-100 text-rose-500 rounded-2xl hover:bg-rose-100/60 transition-all cursor-pointer"
                          >
                            <Trash2 size={14} />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={handleAddAccessory}
                    className="mt-1 flex items-center gap-1 px-3 py-1.5 border border-indigo-150 hover:bg-indigo-50/50 text-indigo-600 rounded-xl text-[10px] font-bold transition-all cursor-pointer"
                  >
                    <Plus size={10} />
                    <span>إضافة إكسسوار+</span>
                  </button>
                </div>

                {/* Media Zone (up to 4 images/videos) */}
                <div className="space-y-2 text-right">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-extrabold text-slate-600">صور وفيديوهات الفستان (حتى 4 وسائط - 50MB كحد أقصى)</label>
                    <span className="text-[10px] font-semibold text-slate-400">{imagePreviewUrls.length}/4</span>
                  </div>
                  {imagePreviewUrls.length > 0 && (
                    <div className="grid grid-cols-4 gap-2">
                      {imagePreviewUrls.map((item, idx) => {
                        const srcUrl = typeof item === 'string' ? item : item.url;
                        const isVid = typeof item === 'object' ? item.isVideo || /\.(mp4|mov|webm|avi)$/i.test(item.path || srcUrl || '') : /\.(mp4|mov|webm|avi)$/i.test(srcUrl || '');
                        return (
                          <div key={idx} className="relative group aspect-square rounded-xl overflow-hidden border border-slate-200 shadow-sm bg-slate-50">
                            {isVid ? (
                              <video src={srcUrl} className="w-full h-full object-cover" muted loop autoPlay playsInline />
                            ) : (
                              <img src={srcUrl} alt={`وسائط ${idx + 1}`} className="w-full h-full object-cover" />
                            )}
                            {idx === 0 && (
                              <span className="absolute top-1 left-1 bg-indigo-600 text-white text-[8px] font-extrabold px-1.5 py-0.5 rounded-full z-10">رئيسية</span>
                            )}
                            {isVid && (
                              <span className="absolute bottom-1 left-1 bg-rose-600 text-white text-[8px] font-extrabold px-1.5 py-0.5 rounded-full z-10">فيديو</span>
                            )}
                            <button
                              type="button"
                              onClick={() => handleRemoveImage(idx)}
                              className="absolute top-1 right-1 w-6 h-6 bg-rose-600 hover:bg-rose-700 text-white rounded-full flex items-center justify-center opacity-100 transition-all shadow-md cursor-pointer z-20 active:scale-95"
                              title="حذف هذه الصورة/الفيديو"
                            >
                              <X size={12} />
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}
                  {imagePreviewUrls.length < 4 && (
                    <label className="flex flex-col items-center justify-center gap-1.5 w-full py-4 border-2 border-dashed border-slate-200 rounded-2xl cursor-pointer hover:border-indigo-400 hover:bg-indigo-50/20 transition-all">
                      <Plus size={16} className="text-indigo-500" />
                      <span className="text-[10px] font-bold text-slate-500">اضغط لرفع صور أو فيديو للفستان</span>
                      <input
                        type="file"
                        accept="image/*,video/*"
                        multiple
                        className="hidden"
                        onChange={handleImageSelect}
                      />
                    </label>
                  )}
                </div>
              </div>

              {/* Pinned Modal Footer */}
              <div className="p-4 border-t border-slate-100 bg-white flex-shrink-0 flex items-center gap-3">
                <button
                  type="submit"
                  disabled={isSaving}
                  className="flex-1 py-3 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white rounded-2xl text-xs font-bold transition-all cursor-pointer text-center shadow-md shadow-indigo-600/10 active:scale-95"
                >
                  {isSaving ? 'جاري حفظ الفستان ورفع الوسائط...' : 'حفظ الفستان بالكتالوج'}
                </button>
                <button
                  type="button"
                  onClick={() => { setIsModalOpen(false); setEditingDress(null); }}
                  className="flex-1 py-3 bg-slate-100 hover:bg-slate-200 text-slate-600 rounded-2xl text-xs font-bold transition-all cursor-pointer text-center"
                >
                  إلغاء
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {deleteConfirm?.isOpen &&
      <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-[9999] flex items-center justify-center p-4 text-right" dir="rtl">
          <div className="bg-white rounded-3xl p-6 max-w-sm w-full border border-slate-100 shadow-xl space-y-4">
            <div className="w-12 h-12 bg-rose-50 text-rose-500 rounded-full flex items-center justify-center mx-auto border border-rose-100">
              <Trash2 size={20} className="animate-pulse" />
            </div>
            <h3 className="text-sm font-extrabold text-slate-800 text-center">حذف الفستان نهائياً</h3>
            <p className="text-xs text-slate-500 font-bold leading-relaxed text-center">
              هل أنتِ متأكدة من رغبتكِ في حذف فستان "{deleteConfirm.title}" من الكتالوج نهائياً؟
            </p>
            <div className="flex items-center gap-3">
              <button
              onClick={handleDeleteSubmit}
              className="flex-1 py-2.5 bg-rose-600 hover:bg-rose-700 text-white rounded-2xl text-xs font-bold transition-all cursor-pointer shadow-sm active:scale-95">
              
                تأكيد الحذف
              </button>
              <button
              onClick={() => setDeleteConfirm(null)}
              className="flex-1 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-655 rounded-2xl text-xs font-bold transition-all cursor-pointer">
              
                إلغاء
              </button>
            </div>
          </div>
        </div>
      }
    </div>);

}