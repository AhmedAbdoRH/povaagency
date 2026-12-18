import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Edit, Trash2, Download, Users, X, ZoomIn, Plus, Play, ExternalLink, Video, Sparkles } from 'lucide-react';
import { ToastContainer, toast } from 'react-toastify';
import 'react-toastify/dist/ReactToastify.css';
import { supabase } from '../lib/supabase';
import type { Client, ClientContent, Page, Service, Specialization, StoreSettings, PhoneVideoItem } from '../types/database';
import { resolveCoreServicesWithPages } from '../data/coreServices';
import { optimizeImage, isImageFile, autoConvertToWebp } from '../utils/imageOptimization';
import { extractDriveVideos, cleanPageDescription, encodeDescriptionWithDriveVideos, normalizeThumbnailUrl, isSectionPriority } from '../utils/pageLinks';
import VideoCoverField from '../components/VideoCoverField';

type FormMode = 'page' | 'spec' | 'client' | 'content' | 'customers' | 'specContent' | 'settings' | null;

interface AdminDashboardProps {
  onSettingsUpdate?: () => void;
}

const emptyPageForm = {
  name: '',
  name_en: '',
  description: '',
  description_en: '',
  image_url: '',
  drive_url: '',
  primary_title: '',
  primary_thumbnail_url: '',
  additional_videos: [] as { id: string; title: string; url: string; thumbnail_url?: string }[],
};
const emptySpecForm = { service_id: '', name: '', name_en: '', description: '', description_en: '', image_url: '', drive_url: '', primary_title: '', primary_thumbnail_url: '', is_priority: false, additional_videos: [] as { id: string; title: string; url: string; thumbnail_url?: string }[] };
const emptyClientForm = { specialization_id: '', name: '', name_en: '', description: '', description_en: '', image_url: '', project_url: '', logo_url: '' };
const emptyContentForm = { client_id: '', title: '', description: '', image_url: '', video_url: '', is_vertical_video: true, content_type: 'image' as 'image' | 'video' | 'text' };

export default function AdminDashboard({ onSettingsUpdate }: AdminDashboardProps) {
  const navigate = useNavigate();
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [activeForm, setActiveForm] = useState<FormMode>(null);
  const [pages, setPages] = useState<Page[]>([]);
  const [services, setServices] = useState<Service[]>([]);
  const [specializations, setSpecializations] = useState<Specialization[]>([]);
  const [clients, setClients] = useState<Client[]>([]);
  const [contents, setContents] = useState<ClientContent[]>([]);
  const [customerRequests, setCustomerRequests] = useState<any[]>([]);
  const [storeSettings, setStoreSettings] = useState<StoreSettings | null>(null);
  const [settingsForm, setSettingsForm] = useState<{ 
    phone_video_url: string;
    phone_video_cover_url: string;
    phone_videos: PhoneVideoItem[];
  }>({ 
    phone_video_url: '',
    phone_video_cover_url: '',
    phone_videos: []
  });

  const parseStoreSettingsToForm = (data: StoreSettings | null) => {
    if (!data) return { phone_video_url: '', phone_video_cover_url: '', phone_videos: [] };

    const cover = (data as any)?.phone_video_cover_url ||
      data?.theme_settings?.phone_video_cover_url ||
      data?.theme_settings?.phone_video_cover ||
      '';

    let videos: PhoneVideoItem[] = [];
    if (Array.isArray(data.theme_settings?.phone_videos) && data.theme_settings.phone_videos.length > 0) {
      videos = data.theme_settings.phone_videos.map((v, i) => ({
        id: v.id || `v-${i}-${Date.now()}`,
        video_url: v.video_url || '',
        cover_url: v.cover_url || '',
        title: v.title || `فيديو ${i + 1}`
      }));
    } else if (Array.isArray(data.hero_video_urls) && data.hero_video_urls.length > 0) {
      videos = data.hero_video_urls.map((url, i) => ({
        id: `hero-${i}-${Date.now()}`,
        video_url: url,
        cover_url: i === 0 ? cover : '',
        title: `فيديو ${i + 1}`
      }));
    } else if (data.phone_video_url) {
      videos = [{
        id: `v-1-${Date.now()}`,
        video_url: data.phone_video_url,
        cover_url: cover,
        title: 'فيديو 1'
      }];
    }

    if (videos.length === 0) {
      videos = [{
        id: `v-new-${Date.now()}`,
        video_url: '',
        cover_url: '',
        title: 'فيديو 1'
      }];
    }

    return {
      phone_video_url: videos[0]?.video_url || data.phone_video_url || '',
      phone_video_cover_url: videos[0]?.cover_url || cover,
      phone_videos: videos
    };
  };
  const [selectedPage, setSelectedPage] = useState<string | null>(null);
  const [selectedSpec, setSelectedSpec] = useState<string | null>(null);
  const [selectedClient, setSelectedClient] = useState<string | null>(null);
  const [editingPage, setEditingPage] = useState<string | null>(null);
  const [editingSpec, setEditingSpec] = useState<string | null>(null);
  const [editingClient, setEditingClient] = useState<string | null>(null);
  const [editingContent, setEditingContent] = useState<string | null>(null);
  const [pageForm, setPageForm] = useState(emptyPageForm);
  const [specForm, setSpecForm] = useState(emptySpecForm);
  const [clientForm, setClientForm] = useState(emptyClientForm);
  const [contentForm, setContentForm] = useState(emptyContentForm);
  const [zoomedImage, setZoomedImage] = useState<string | null>(null);

  const linkedCoreServices = useMemo(() => resolveCoreServicesWithPages(pages), [pages]);
  const selectedPageServiceIds = useMemo(() => services.filter(s => s.page_id === selectedPage).map(s => s.id), [services, selectedPage]);
  const filteredSpecs = useMemo(() => specializations.filter(s => !selectedPage || selectedPageServiceIds.includes(s.service_id)), [specializations, selectedPage, selectedPageServiceIds]);
  const filteredClients = useMemo(() => clients.filter(c => !selectedSpec || c.specialization_id === selectedSpec), [clients, selectedSpec]);
  const filteredContents = useMemo(() => contents.filter(c => !selectedClient || c.client_id === selectedClient), [contents, selectedClient]);

  const primaryService = (pageId: string | null) => services.find(s => s.page_id === pageId) || null;

  const fetchData = async () => {
    setLoading(true);
    try {
      const [p, s, sp, c, cc, cr, settings] = await Promise.all([
        supabase.from('pages').select('*').order('display_order', { ascending: true }).order('created_at', { ascending: true }),
        supabase.from('services').select('*').order('display_order', { ascending: true }).order('created_at', { ascending: true }),
        supabase.from('specializations').select('*').order('display_order', { ascending: true }).order('created_at', { ascending: true }),
        supabase.from('clients').select('*, content:client_content(*)').order('display_order', { ascending: true }).order('created_at', { ascending: true }),
        supabase.from('client_content').select('*').order('display_order', { ascending: true }).order('created_at', { ascending: true }),
        supabase.from('collaboration_requests').select('*').order('created_at', { ascending: false }),
        supabase.from('store_settings').select('*').single(),
      ]);
      if (p.error) throw p.error;
      if (s.error) throw s.error;
      if (sp.error) throw sp.error;
      if (c.error) throw c.error;
      if (cc.error) throw cc.error;
      if (cr.error) throw cr.error;
      if (settings.error && settings.error.code !== 'PGRST116') throw settings.error; // PGRST116 means no rows, which is acceptable
      setPages(p.data || []);
      setServices(s.data || []);
      setSpecializations(sp.data || []);
      setClients(c.data || []);
      setContents(cc.data || []);
      setCustomerRequests(cr.data || []);
      setStoreSettings(settings.data || null);
      if (settings.data) {
        setSettingsForm(parseStoreSettingsToForm(settings.data));
      }
    } catch (error: any) {
      toast.error(`خطأ: ${error.message}`);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const init = async () => {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return navigate('/admin/login');
      await fetchData();
    };
    init();
  }, [navigate]);

  useEffect(() => {
    if (selectedPage && !editingSpec) setSpecForm(v => ({ ...v, service_id: primaryService(selectedPage)?.id || '' }));
  }, [selectedPage, editingSpec, services]);

  const resetForms = () => {
    setActiveForm(null);
    setEditingPage(null);
    setEditingSpec(null);
    setEditingClient(null);
    setEditingContent(null);
    setPageForm(emptyPageForm);
    setSpecForm({ ...emptySpecForm, service_id: selectedPage ? (primaryService(selectedPage)?.id || '') : '' });
    setClientForm({ ...emptyClientForm, specialization_id: selectedSpec || '' });
    setContentForm({ ...emptyContentForm, client_id: selectedClient || '' });
    if (storeSettings) {
      setSettingsForm(parseStoreSettingsToForm(storeSettings));
    }
  };

  const scrollToForm = () => {
    setTimeout(() => {
      window.scrollTo({ top: document.body.scrollHeight, behavior: 'smooth' });
    }, 100);
  };

  const uploadImage = async (file: File, target: 'page-image' | 'spec' | 'client' | 'client-logo' | 'content') => {
    setUploading(true);
    try {
      if (!isImageFile(file)) {
        throw new Error('الملف يجب أن يكون صورة (JPEG, PNG, WebP, GIF)');
      }

      let optimizedFile = file;
      try {
        toast.info('جاري تحويل الصورة إلى WebP مضغوطة...');
        // Use improved quality settings for better results while keeping file size small
        optimizedFile = await autoConvertToWebp(file, {
          maxWidth: 1920,
          maxHeight: 1920,
          quality: 0.75,
          format: 'webp',
        });
      } catch (error) {
        console.warn('Failed to convert image to WebP, using original:', error);
      }

      const ext = optimizedFile.name.split('.').pop();
      const fileName = `${Date.now()}_${Math.random().toString(36).slice(2)}.${ext}`;

      toast.info('جاري رفع الصورة...');
      const uploaded = await supabase.storage.from('services').upload(fileName, optimizedFile, { upsert: true });

      if (uploaded.error) throw uploaded.error;

      const { data } = supabase.storage.from('services').getPublicUrl(fileName);

      if (target === 'page-image') setPageForm(v => ({ ...v, image_url: data.publicUrl }));
      if (target === 'spec') setSpecForm(v => ({ ...v, image_url: data.publicUrl }));
      if (target === 'client') setClientForm(v => ({ ...v, image_url: data.publicUrl }));
      if (target === 'client-logo') setClientForm(v => ({ ...v, logo_url: data.publicUrl }));
      if (target === 'content') setContentForm(v => ({ ...v, image_url: data.publicUrl }));

      toast.success('تم رفع الصورة بنجاح ✨');
    } catch (error: any) {
      toast.error(`خطأ: ${error.message}`);
    } finally {
      setUploading(false);
    }
  };

  const ensurePrimaryService = async (pageId: string) => {
    const current = primaryService(pageId);
    if (current) return current.id;
    const page = pages.find(p => p.id === pageId);
    const result = await supabase.from('services').insert([{ page_id: pageId, name: page?.name || 'خدمة', description: page?.description || '', image_url: page?.image_url || '' }]).select().single();
    if (result.error) throw result.error;
    setServices(prev => [result.data, ...prev]);
    return result.data.id;
  };

  const savePage = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanDesc = cleanPageDescription(pageForm.description);
    const cleanDescEn = cleanPageDescription(pageForm.description_en);
    const driveUrl = pageForm.drive_url?.trim() || null;
    const additionalVideos = (pageForm.additional_videos || []).filter(v => v.url && v.url.trim()).map(v => ({
      id: v.id,
      title: v.title,
      url: v.url,
      thumbnail_url: v.thumbnail_url || null
    }));

    // Encode in description for fallback persistence
    const encodedDesc = encodeDescriptionWithDriveVideos(cleanDesc, driveUrl, additionalVideos, pageForm.primary_thumbnail_url, pageForm.primary_title);

    const fullPayload: any = {
      name: pageForm.name,
      name_en: pageForm.name_en || null,
      description: encodedDesc,
      description_en: cleanDescEn || null,
      image_url: pageForm.image_url || null,
      drive_url: driveUrl,
      custom_links: additionalVideos.length > 0 ? additionalVideos : null,
    };

    let op = editingPage 
      ? supabase.from('pages').update(fullPayload).eq('id', editingPage) 
      : supabase.from('pages').insert([fullPayload]);
    
    let { error } = await op;

    // If Supabase table doesn't have the new columns yet, fall back without columns
    if (error && (
      error.message.includes('drive_url') || 
      error.message.includes('custom_links') ||
      error.message.includes('column')
    )) {
      const fallbackPayload = {
        name: pageForm.name,
        name_en: pageForm.name_en || null,
        description: encodedDesc,
        description_en: cleanDescEn || null,
        image_url: pageForm.image_url || null,
      };
      const fallbackOp = editingPage 
        ? supabase.from('pages').update(fallbackPayload).eq('id', editingPage) 
        : supabase.from('pages').insert([fallbackPayload]);
      const fallbackRes = await fallbackOp;
      error = fallbackRes.error;
    }

    if (error) return toast.error(`خطأ: ${error.message}`);
    toast.success(editingPage ? 'تم تحديث الخدمة الرئيسية وفيديوهات Google Drive بنجاح.' : 'تم ربط الخدمة وفيديوهات Google Drive بنجاح.');
    resetForms();
    await fetchData();
  };

  const saveSpec = async (e: React.FormEvent) => {
    e.preventDefault();
    const serviceId = specForm.service_id || (selectedPage ? await ensurePrimaryService(selectedPage) : '');
    
    const cleanDesc = cleanPageDescription(specForm.description);
    const cleanDescEn = cleanPageDescription(specForm.description_en);
    const driveUrl = specForm.drive_url?.trim() || null;
    const additionalVideos = (specForm.additional_videos || []).filter(v => v.url && v.url.trim());

    // Encode in description for fallback persistence including is_priority
    const encodedDesc = encodeDescriptionWithDriveVideos(
      cleanDesc,
      driveUrl,
      additionalVideos,
      specForm.primary_thumbnail_url,
      specForm.primary_title,
      specForm.is_priority
    );

    const fullPayload: any = {
      service_id: serviceId,
      name: specForm.name,
      name_en: specForm.name_en || null,
      description: encodedDesc,
      description_en: cleanDescEn || null,
      image_url: specForm.image_url || null,
      drive_url: driveUrl,
      custom_links: additionalVideos.length > 0 ? additionalVideos : null,
      display_order: specForm.is_priority ? -1 : 0,
    };

    let op = editingSpec 
      ? supabase.from('specializations').update(fullPayload).eq('id', editingSpec) 
      : supabase.from('specializations').insert([fullPayload]);
    
    let { error } = await op;

    // If Supabase table doesn't have the new columns yet, fall back without columns
    if (error && (
      error.message.includes('drive_url') || 
      error.message.includes('custom_links') ||
      error.message.includes('column')
    )) {
      const fallbackPayload = {
        service_id: serviceId,
        name: specForm.name,
        name_en: specForm.name_en || null,
        description: encodedDesc,
        description_en: cleanDescEn || null,
        image_url: specForm.image_url || null,
      };
      const fallbackOp = editingSpec 
        ? supabase.from('specializations').update(fallbackPayload).eq('id', editingSpec) 
        : supabase.from('specializations').insert([fallbackPayload]);
      const fallbackRes = await fallbackOp;
      error = fallbackRes.error;
    }

    if (error) return toast.error(`خطأ: ${error.message}`);
    toast.success(editingSpec ? 'تم تحديث القسم وفيديوهات Google Drive بنجاح.' : 'تمت إضافة القسم وفيديوهات Google Drive بنجاح.');
    resetForms();
    await fetchData();
  };

  const saveClient = async (e: React.FormEvent) => {
    e.preventDefault();
    const op = editingClient ? supabase.from('clients').update(clientForm).eq('id', editingClient) : supabase.from('clients').insert([clientForm]);
    const { error } = await op;
    if (error) return toast.error(`خطأ: ${error.message}`);
    toast.success(editingClient ? 'تم تحديث العمل.' : 'تمت إضافة العمل.');
    resetForms();
    await fetchData();
  };

  const saveContent = async (e: React.FormEvent) => {
    e.preventDefault();
    const op = editingContent ? supabase.from('client_content').update(contentForm).eq('id', editingContent) : supabase.from('client_content').insert([contentForm]);
    const { error } = await op;
    if (error) return toast.error(`خطأ: ${error.message}`);
    toast.success(editingContent ? 'تم تحديث المحتوى.' : 'تمت إضافة المحتوى.');
    resetForms();
    await fetchData();
  };

  const saveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      // Clean up phone_videos list
      const cleanVideos: PhoneVideoItem[] = settingsForm.phone_videos
        .filter(v => v.video_url && v.video_url.trim() !== '')
        .map((v, i) => ({
          id: v.id || `v-${i}-${Date.now()}`,
          video_url: v.video_url.trim(),
          cover_url: v.cover_url ? v.cover_url.trim() : null,
          title: v.title ? v.title.trim() : `فيديو ${i + 1}`
        }));

      const primaryVideo = cleanVideos[0] || null;
      const primaryVideoUrl = primaryVideo ? primaryVideo.video_url : (settingsForm.phone_video_url?.trim() || null);
      const primaryCoverUrl = primaryVideo ? primaryVideo.cover_url : (settingsForm.phone_video_cover_url?.trim() || null);
      const allVideoUrls = cleanVideos.map(v => v.video_url);

      const updatedThemeSettings = {
        ...(storeSettings?.theme_settings || {}),
        phone_videos: cleanVideos,
        phone_video_cover_url: primaryCoverUrl || undefined,
        phone_video_cover: primaryCoverUrl || undefined,
      };

      // Try saving with phone_video_cover_url column if it exists, otherwise fall back to theme_settings
      const basePayload: any = {
        id: storeSettings?.id || undefined, 
        phone_video_url: primaryVideoUrl,
        phone_video_cover_url: primaryCoverUrl,
        hero_video_urls: allVideoUrls.length > 0 ? allVideoUrls : null,
        theme_settings: updatedThemeSettings,
        updated_at: new Date().toISOString()
      };

      let { error } = await supabase
        .from('store_settings')
        .upsert(basePayload);
      
      if (error && (error.message.includes('column') || error.message.includes('phone_video_cover_url'))) {
        // Fallback without the phone_video_cover_url column, safely stored in theme_settings JSON
        delete basePayload.phone_video_cover_url;
        const fallbackRes = await supabase
          .from('store_settings')
          .upsert(basePayload);
        error = fallbackRes.error;
      }
      
      if (error) throw error;
      toast.success(
        cleanVideos.length > 1
          ? `تم حفظ ${cleanVideos.length} فيديوهات بنجاح! سيتم التبديل بينها في كل زيارة للموقع ✨`
          : 'تم تحديث إعدادات الفيديو والكفر بنجاح ✨'
      );
      resetForms();
      await fetchData();
      if (onSettingsUpdate) onSettingsUpdate();
    } catch (error: any) {
      toast.error(`خطأ: ${error.message}`);
    }
  };

  const removeItem = async (table: 'pages' | 'specializations' | 'clients' | 'client_content' | 'collaboration_requests', id: string) => {
    if (!window.confirm('هل أنت متأكد من الحذف؟')) return;
    const { error } = await supabase.from(table).delete().eq('id', id);
    if (error) return toast.error(`خطأ: ${error.message}`);
    toast.success('تم الحذف.');
    await fetchData();
  };

  const exportCustomersToCSV = () => {
    if (customerRequests.length === 0) return toast.info('لا توجد بيانات لتصديرها');

    const headers = ['الاسم', 'رقم الهاتف', 'الخدمات المختارة', 'تاريخ الطلب'];
    const rows = customerRequests.map(req => [
      req.name,
      req.phone,
      Array.isArray(req.selected_services) ? req.selected_services.join(' - ') : req.selected_services,
      new Date(req.created_at).toLocaleString('ar-EG')
    ]);

    const csvContent = "\uFEFF" + [headers, ...rows].map(e => e.join(",")).join("\n");
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.setAttribute("href", url);
    link.setAttribute("download", `customer_data_${new Date().toLocaleDateString()}.csv`);
    link.style.visibility = 'hidden';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handleEditClick = (e: React.MouseEvent, linkedPage: Page | null, item: ReturnType<typeof resolveCoreServicesWithPages>[number]) => {
    e.stopPropagation();
    if (linkedPage) {
      setEditingPage(linkedPage.id);
      const extracted = extractDriveVideos(linkedPage);
      setPageForm({
        name: linkedPage.name,
        name_en: linkedPage.name_en || '',
        description: cleanPageDescription(linkedPage.description || ''),
        description_en: cleanPageDescription(linkedPage.description_en || ''),
        image_url: linkedPage.image_url || '',
        drive_url: extracted.primary_url || '',
        primary_title: extracted.primary_title || (extracted.videos[0]?.title !== 'فيديو 1' ? extracted.videos[0]?.title : '') || '',
        primary_thumbnail_url: extracted.videos[0]?.thumbnail_url || '',
        additional_videos: extracted.videos.slice(1).map(v => ({ id: v.id, title: v.title, url: v.url, thumbnail_url: v.thumbnail_url || '' })),
      });
    } else {
      setEditingPage(null);
      setPageForm({
        name: item.title,
        name_en: '',
        description: cleanPageDescription(item.description),
        description_en: '',
        image_url: '',
        drive_url: '',
        primary_title: '',
        primary_thumbnail_url: '',
        additional_videos: [],
      });
    }
    setActiveForm('page');
    scrollToForm();
  };

  const handleAddDirectWork = async (item: ReturnType<typeof resolveCoreServicesWithPages>[number]) => {
    let pageId = item.page?.id;
    
    try {
      // 1. إذا لم تكن الصفحة مرتبطة، نحاول البحث عنها بالاسم أولاً
      if (!pageId) {
        toast.info('جاري البحث عن الصفحة المرتبطة...');
        const { data: existingPage, error: searchError } = await supabase
          .from('pages')
          .select()
          .eq('name', item.title)
          .maybeSingle();
        
        if (searchError) throw searchError;

        if (existingPage) {
          pageId = existingPage.id;
        } else {
          // 2. إذا لم تكن موجودة نهائياً، ننشئها
          toast.info('جاري إنشاء الصفحة في قاعدة البيانات...');
          const { data: newPage, error: pageError } = await supabase
            .from('pages')
            .insert([{
              name: item.title,
              description: item.description,
              is_active: true,
              display_order: 10
            }])
            .select()
            .single();
          
          if (pageError) throw pageError;
          pageId = newPage.id;
        }
      }

      // تحديث البيانات للتأكد من وجود أحدث الخدمات والتخصصات
      await fetchData();

      // 3. التأكد من وجود خدمة (Service) تابعة للصفحة
      let serviceId = '';
      const { data: currentServices } = await supabase.from('services').select().eq('page_id', pageId);
      
      if (!currentServices || currentServices.length === 0) {
        const { data: newService, error: serviceError } = await supabase
          .from('services')
          .insert([{
            page_id: pageId,
            name: item.title,
            is_active: true,
            display_order: 0,
          }])
          .select()
          .single();

        if (serviceError) throw serviceError;
        serviceId = newService.id;
      } else {
        serviceId = currentServices[0].id;
      }

      // 4. التأكد من وجود تخصص (Specialization)
      let specializationId = '';
      const { data: currentSpecs } = await supabase.from('specializations').select().eq('service_id', serviceId);
      
      if (!currentSpecs || currentSpecs.length === 0) {
        const { data: newSpec, error: specError } = await supabase
          .from('specializations')
          .insert([{
            service_id: serviceId,
            name: 'المحفظة',
            is_active: true,
            display_order: 0,
          }])
          .select()
          .single();

        if (specError) throw specError;
        specializationId = newSpec.id;
      } else {
        specializationId = currentSpecs[0].id;
      }

      // 5. التأكد من وجود عميل (Client)
      let clientId = '';
      const { data: currentClients } = await supabase.from('clients').select().eq('specialization_id', specializationId);
      
      if (!currentClients || currentClients.length === 0) {
        const { data: newClient, error: clientError } = await supabase
          .from('clients')
          .insert([{
            specialization_id: specializationId,
            name: 'العملاء الرئيسيين',
            is_active: true,
            display_order: 0,
          }])
          .select()
          .single();

        if (clientError) throw clientError;
        clientId = newClient.id;
      } else {
        clientId = currentClients[0].id;
      }

      // 6. تحديث سياق الواجهة (Breadcrumbs & visibility)
      setSelectedPage(pageId);
      setSelectedSpec(specializationId);
      setSelectedClient(clientId);

      // 7. فتح نموذج إضافة المحتوى
      setContentForm({
        ...emptyContentForm,
        client_id: clientId,
        title: '',
        description: '',
        image_url: '',
        video_url: '',
        is_vertical_video: true,
        content_type: 'image' as const,
      });
      setActiveForm('content');
      
      setTimeout(() => {
        scrollToForm();
      }, 300);

      await fetchData();
      toast.success('تم التجهيز بنجاح! يمكنك الآن رفع الكارت.');
    } catch (err: any) {
      toast.error(`خطأ: ${err.message}`);
    }
  };

  const renderTopCard = (item: ReturnType<typeof resolveCoreServicesWithPages>[number]) => {
    const linkedPage = item.page;
    return (
      <div
        key={item.slug}
        className={`group relative overflow-hidden rounded-2xl border-2 bg-gradient-to-br ${item.bgGradient} shadow-lg transition-all duration-500 hover:shadow-2xl hover:scale-105 cursor-pointer ${item.borderColor}`}
        onClick={() => {
          if (linkedPage) {
            setSelectedPage(linkedPage.id);
            setSelectedSpec(null);
            setSelectedClient(null);
          } else {
            toast.info('هذه الخدمة غير مربوطة بقاعدة البيانات. يمكنك ربطها من زر التعديل.');
          }
        }}
      >
        {linkedPage?.image_url && (
          <img
            src={linkedPage.image_url}
            alt={item.title}
            className="absolute inset-0 h-full w-full object-cover opacity-20 transition-opacity duration-500 group-hover:opacity-30"
          />
        )}

        <div className="absolute inset-0 bg-black/40 group-hover:bg-black/30 transition-all duration-500" />

        <div className="pointer-events-none relative z-10 flex h-full flex-col p-6">
          <div className="mb-4 flex items-start justify-between">
            <div
              className={`h-14 w-14 rounded-xl border-2 border-white/30 bg-white/10 shadow-lg backdrop-blur-md transition-transform duration-300 group-hover:scale-110 ${item.iconColor} flex items-center justify-center`}
            >
              <item.icon className="h-7 w-7 text-white drop-shadow-[0_2px_4px_rgba(0,0,0,0.3)]" strokeWidth={2} />
            </div>
          </div>

          <h3 className="mb-2 text-xl font-bold text-white leading-tight drop-shadow-[0_2px_4px_rgba(0,0,0,0.5)]">
            {item.title}
          </h3>

          <div className="flex-grow" />

          <button
            onClick={(e) => handleEditClick(e, linkedPage, item)}
            className="pointer-events-auto z-30 flex items-center justify-center gap-2 rounded-xl bg-white/90 px-4 py-2.5 text-gray-900 font-bold hover:bg-white transition-all duration-300 shadow-lg hover:shadow-xl"
            title="تعديل الصورة والمعلومات"
          >
            <Edit className="h-4 w-4" />
            <span className="text-sm">تعديل</span>
          </button>
          {(item.slug === 'marketing-strategy' || item.slug === 'social-media-campaigns') && (
            <button
              onClick={(e) => {
                e.stopPropagation();
                handleAddDirectWork(item);
              }}
              className="pointer-events-auto z-30 flex items-center justify-center gap-2 rounded-xl bg-white/90 px-4 py-2.5 text-gray-900 font-bold hover:bg-white transition-all duration-300 shadow-lg hover:shadow-xl"
              title="إضافة عمل مباشر"
            >
              <Plus className="h-4 w-4" />
              <span className="text-sm">إضافة عمل مباشر</span>
            </button>
          )}
        </div>

        <item.icon
          className={`pointer-events-none absolute -bottom-6 -right-6 h-32 w-32 rotate-12 opacity-5 transition-all duration-1000 ease-in-out group-hover:rotate-45 group-hover:scale-125 ${item.iconColor}`}
        />
      </div>
    );
  };

  if (loading) return <div className="flex min-h-screen items-center justify-center bg-gray-900 text-white">جاري التحميل...</div>;

  return (
    <div className="flex flex-col min-h-screen bg-gradient-to-br from-gray-900 via-gray-800 to-gray-900 text-white" dir="rtl">
      <ToastContainer position="top-right" />
      <div className="container mx-auto p-6 flex-grow">
        <div className="mb-8 flex items-center justify-between">
          <div className="flex items-center gap-4">
            <img
              src="https://res.cloudinary.com/dvikey3wc/image/upload/v1777437920/agency-logo_lbppdi.png"
              alt="POVA Agency"
              className="h-12 w-auto object-contain"
            />
            <div>
              <h1 className="bg-gradient-to-r from-blue-400 to-purple-500 bg-clip-text text-4xl font-bold text-transparent">لوحة التحكم</h1>
              <p className="mt-2 text-sm text-gray-400">الخدمات الرئيسية هنا هي نفس كروت قسم حلول متكاملة لنجاحك الرقمي.</p>
            </div>
          </div>
          <button onClick={() => { supabase.auth.signOut(); navigate('/admin/login'); }} className="rounded-xl border border-red-500/30 bg-red-500/20 px-5 py-3 text-red-300">تسجيل الخروج</button>
        </div>

        <div className="mb-6 flex items-center gap-4 text-sm">
          <div className="flex items-center gap-2">
            <button onClick={() => { setActiveForm(null); setSelectedPage(null); setSelectedSpec(null); setSelectedClient(null); }} className={!selectedPage && activeForm !== 'customers' ? 'font-bold text-blue-400' : 'text-gray-400'}>الخدمات الرئيسية</button>
            {selectedPage && <><span>/</span><button onClick={() => { setSelectedSpec(null); setSelectedClient(null); }} className={!selectedSpec ? 'font-bold text-pink-400' : 'text-gray-400'}>الأقسام</button></>}
            {selectedSpec && <><span>/</span><button onClick={() => setSelectedClient(null)} className={!selectedClient ? 'font-bold text-green-400' : 'text-gray-400'}>العملاء</button></>}
            {selectedClient && <><span>/</span><span className="font-bold text-orange-400">محتوى العميل</span></>}
          </div>
          <div className="h-4 w-px bg-gray-700 mx-2" />
        </div>

        <div className="rounded-3xl border border-gray-700/50 bg-gray-800/50 p-6">
          {!selectedPage && (
            <div>
              <h2 className="text-3xl font-bold text-blue-300">الخدمات الرئيسية</h2>
              <p className="mt-2 mb-6 text-sm text-gray-400">كل الخدمات الظاهرة في قسم حلول متكاملة لنجاحك الرقمي موجودة هنا دائمًا، سواء كانت مربوطة بالقاعدة أو لا.</p>
              <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">{linkedCoreServices.map(renderTopCard)}</div>
              {activeForm === 'page' && (
                <form onSubmit={savePage} className="mt-6 grid gap-4 rounded-2xl border border-gray-600/50 bg-gray-700/30 p-5">
                  <input value={pageForm.name} onChange={e => setPageForm({ ...pageForm, name: e.target.value })} placeholder="اسم الخدمة الرئيسية" className="rounded-xl bg-gray-800/50 p-4" required />
                  <input value={pageForm.name_en} onChange={e => setPageForm({ ...pageForm, name_en: e.target.value })} placeholder="اسم الخدمة الرئيسية (إنجليزي)" className="rounded-xl bg-gray-800/50 p-4" />
                  <textarea value={pageForm.description} onChange={e => setPageForm({ ...pageForm, description: e.target.value })} placeholder="وصف الخدمة الرئيسية" rows={3} className="rounded-xl bg-gray-800/50 p-4" />
                  <textarea value={pageForm.description_en} onChange={e => setPageForm({ ...pageForm, description_en: e.target.value })} placeholder="وصف الخدمة الرئيسية (إنجليزي)" rows={3} className="rounded-xl bg-gray-800/50 p-4" />

                  {/* قسم فيديوهات الخدمة من Google Drive فقط */}
                  <div className="rounded-2xl border border-blue-500/30 bg-blue-950/20 p-5 space-y-4">
                    <div className="flex items-center gap-2.5 border-b border-blue-500/20 pb-3">
                      <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-blue-500/20 text-blue-400 border border-blue-500/30">
                        <Video className="h-5 w-5" />
                      </div>
                      <div>
                        <h4 className="text-sm font-bold text-blue-200 flex items-center gap-2">
                          <span>فيديوهات الخدمة من Google Drive</span>
                          <span className="text-[10px] bg-blue-500/20 text-blue-300 px-2 py-0.5 rounded-full font-normal">
                            مشغل مدمج
                          </span>
                        </h4>
                        <p className="text-xs text-gray-400">
                          تظهر الفيديوهات بمشغل مدمج مباشرة تحت وصف الخدمة وقبل أزرار الأقسام
                        </p>
                      </div>
                    </div>

                    {/* حقل رابط وعنوان فيديو Google Drive الرئيسي */}
                    <div className="space-y-3">
                      <div className="flex items-center justify-between text-xs">
                        <label className="font-semibold text-gray-200 flex items-center gap-1.5">
                          <Play className="h-3.5 w-3.5 text-blue-400 fill-current" />
                          <span>فيديو Google Drive الرئيسي:</span>
                        </label>
                        {pageForm.drive_url && (
                          <a
                            href={pageForm.drive_url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-blue-400 hover:text-blue-300 flex items-center gap-1 underline"
                          >
                            <span>فتح للتجربة</span>
                            <ExternalLink className="h-3 w-3" />
                          </a>
                        )}
                      </div>

                      {/* عنوان الفيديو الأول */}
                      <div>
                        <label className="block text-xs text-gray-400 mb-1">
                          عنوان الفيديو الأول (اختياري - يظهر على الكفر):
                        </label>
                        <input
                          type="text"
                          value={pageForm.primary_title}
                          onChange={e => setPageForm({ ...pageForm, primary_title: e.target.value })}
                          placeholder="مثلاً: جولة تعريفية بالخدمة"
                          className="w-full rounded-xl bg-gray-800/80 border border-gray-700 p-3 text-sm text-white placeholder-gray-500 focus:border-blue-500 focus:outline-none"
                        />
                      </div>

                      {/* رابط الفيديو في درايف */}
                      <div>
                        <label className="block text-xs text-gray-400 mb-1">
                          رابط الفيديو في Google Drive:
                        </label>
                        <input
                          type="url"
                          value={pageForm.drive_url}
                          onChange={e => setPageForm({ ...pageForm, drive_url: e.target.value })}
                          placeholder="https://drive.google.com/file/d/1.../view?usp=sharing"
                          className="w-full rounded-xl bg-gray-800/80 border border-gray-700 p-3.5 text-sm text-white placeholder-gray-500 focus:border-blue-500 focus:outline-none"
                        />
                        <p className="mt-1 text-[11px] text-gray-400 leading-relaxed">
                          💡 انسخ رابط المشاركة للفيديو من Google Drive. تأكد من ضبط إعداد المشاركة في درايف على: <strong className="text-blue-300 font-semibold">أي شخص لديه الرابط (Anyone with the link)</strong> ليعمل المشغل لجميع زوار الموقع.
                        </p>
                      </div>
                      
                      {/* كفر الفيديو الرئيسي - رفع مباشر من الجهاز */}
                      <VideoCoverField
                        label="صورة كفر الفيديو الرئيسي (اختياري)"
                        sublabel="يُفضل صورة طولية بمقاس 9:16 كالريلز"
                        coverUrl={pageForm.primary_thumbnail_url}
                        onChange={url => setPageForm({ ...pageForm, primary_thumbnail_url: url })}
                        idPrefix="page-primary-cover"
                      />
                    </div>

                    {/* فيديوهات Google Drive إضافية */}
                    <div className="pt-2 border-t border-white/5">
                      <div className="flex items-center justify-between mb-2">
                        <span className="text-xs text-gray-300 font-medium">
                          فيديوهات Google Drive إضافية (اختياري):
                        </span>
                        <button
                          type="button"
                          onClick={() => setPageForm({
                            ...pageForm,
                            additional_videos: [
                              ...(pageForm.additional_videos || []),
                              { id: `vid_${Date.now()}`, title: '', url: '' }
                            ]
                          })}
                          className="text-xs text-blue-400 hover:text-blue-300 flex items-center gap-1 bg-blue-500/10 px-2.5 py-1 rounded-lg border border-blue-500/20"
                        >
                          <Plus className="h-3 w-3" />
                          <span>إضافة فيديو درايف آخر</span>
                        </button>
                      </div>

                      {(pageForm.additional_videos || []).map((vid, idx) => (
                        <div key={vid.id || idx} className="flex flex-col gap-2 mt-2 bg-gray-800/50 p-2 rounded-xl border border-gray-700">
                          <div className="flex items-center gap-2">
                            <input
                              type="text"
                              value={vid.title || ''}
                              onChange={e => {
                                const updated = [...(pageForm.additional_videos || [])];
                                updated[idx] = { ...updated[idx], title: e.target.value };
                                setPageForm({ ...pageForm, additional_videos: updated });
                              }}
                              placeholder="عنوان الفيديو (مثلاً: استعراض تفصيلي)"
                              className="w-1/3 rounded-lg bg-gray-900/80 border border-gray-700 p-2 text-xs text-white"
                            />
                            <input
                              type="url"
                              value={vid.url}
                              onChange={e => {
                                const updated = [...(pageForm.additional_videos || [])];
                                updated[idx] = { ...updated[idx], url: e.target.value };
                                setPageForm({ ...pageForm, additional_videos: updated });
                              }}
                              placeholder="رابط الفيديو في درايف https://drive.google.com/file/d/..."
                              className="flex-1 rounded-lg bg-gray-900/80 border border-gray-700 p-2 text-xs text-white"
                            />
                          </div>
                          {/* كفر الفيديو الإضافي - رفع مباشر من الجهاز */}
                          <VideoCoverField
                            label={`كفر الفيديو #${idx + 2} (اختياري)`}
                            sublabel="يُفضل صورة طولية بمقاس 9:16"
                            coverUrl={vid.thumbnail_url}
                            onChange={url => {
                              const updated = [...(pageForm.additional_videos || [])];
                              updated[idx] = { ...updated[idx], thumbnail_url: url };
                              setPageForm({ ...pageForm, additional_videos: updated });
                            }}
                            idPrefix={`page-add-cover-${idx}`}
                          />
                          <div className="flex items-center justify-end gap-2">
                            {vid.url && (
                              <a
                                href={vid.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="p-1.5 text-blue-400 hover:text-blue-300"
                                title="تجربة الرابط"
                              >
                              <ExternalLink className="h-3.5 w-3.5" />
                            </a>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              const updated = (pageForm.additional_videos || []).filter((_, i) => i !== idx);
                              setPageForm({ ...pageForm, additional_videos: updated });
                            }}
                            className="p-1.5 text-red-400 hover:text-red-300 hover:bg-red-500/10 rounded-lg"
                            title="حذف الفيديو"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  {pageForm.image_url && (
                    <div className="relative rounded-xl overflow-hidden">
                      <img src={pageForm.image_url} alt="صورة الخدمة" className="h-40 w-full object-cover" />
                      <button
                        type="button"
                        onClick={() => setPageForm({ ...pageForm, image_url: '' })}
                        className="absolute top-2 right-2 rounded-lg bg-red-500/80 p-2 text-white hover:bg-red-500 transition-colors"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                  )}

                  <div className="grid grid-cols-1 gap-2">
                    <label className="text-sm text-gray-400">صورة الخدمة الرئيسية</label>
                    <input type="file" accept="image/*" onChange={e => e.target.files?.[0] && uploadImage(e.target.files[0], 'page-image')} className="rounded-xl bg-gray-800/50 p-3" />
                  </div>

                  {uploading && <div className="text-sm text-blue-300">جارٍ الرفع...</div>}
                  <div className="grid grid-cols-2 gap-3">
                    <button type="submit" className="rounded-xl bg-blue-600 p-4">{editingPage ? 'تحديث' : 'ربط الخدمة'}</button>
                    <button type="button" onClick={resetForms} className="rounded-xl bg-gray-700 p-4">إغلاق</button>
                  </div>
                </form>
              )}
            </div>
          )}

          {selectedPage && !selectedSpec && (
            <div>
              <div className="mb-6 flex items-center justify-between">
                <div>
                  <h2 className="text-3xl font-bold text-pink-300">الأقسام - {pages.find(p => p.id === selectedPage)?.name}</h2>
                  <p className="mt-2 text-sm text-gray-400">هذه الأقسام تظهر مباشرة داخل صفحة الخدمة الرئيسية.</p>
                </div>
                <button onClick={() => { resetForms(); setSpecForm(v => ({ ...v, service_id: primaryService(selectedPage)?.id || '' })); setActiveForm('spec'); scrollToForm(); }} className="rounded-xl bg-pink-500/20 px-4 py-2 text-pink-200">إضافة قسم</button>
              </div>
              <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">{filteredSpecs.map(spec => (
                <div key={spec.id} className="overflow-hidden rounded-2xl border border-gray-600/50 bg-gray-700/30 flex flex-col">
                  <button onClick={() => { setSelectedSpec(spec.id); setSelectedClient(null); }} className="w-full text-right flex-grow">
                    <div className="relative aspect-square">
                      {spec.image_url ? <img src={spec.image_url} alt={spec.name} className="h-full w-full object-cover" /> : <div className="h-full w-full bg-gray-800/50" />}
                      <div className="absolute inset-0 bg-gradient-to-t from-black/70 to-transparent" />
                      {isSectionPriority(spec) && (
                        <div className="absolute top-2 right-2 rounded-full bg-amber-500/90 text-black px-2.5 py-0.5 text-[11px] font-black shadow-lg flex items-center gap-1 backdrop-blur-sm">
                          <span>⭐ أولوية ظهور</span>
                        </div>
                      )}
                      <div className="absolute bottom-0 left-0 right-0 p-3"><h3 className="line-clamp-2 font-bold">{spec.name}</h3></div>
                    </div>
                  </button>
                  <div className="flex gap-2 p-3">
                    <button onClick={() => { 
                      const specData = specializations.find(s => s.id === spec.id);
                      const extracted = specData ? extractDriveVideos(specData as any) : { primary_url: '', videos: [] };
                      const priority = isSectionPriority(spec);
                      setEditingSpec(spec.id); 
                      setSpecForm({ 
                        service_id: spec.service_id, 
                        name: spec.name, 
                        name_en: spec.name_en || '', 
                        description: spec.description || '', 
                        description_en: spec.description_en || '', 
                        image_url: spec.image_url || '',
                        drive_url: extracted.primary_url || '',
                        primary_title: extracted.primary_title || (extracted.videos[0]?.title !== 'فيديو 1' ? extracted.videos[0]?.title : '') || '',
                        primary_thumbnail_url: extracted.videos[0]?.thumbnail_url || '',
                        is_priority: priority,
                        additional_videos: extracted.videos.slice(1).map(v => ({ id: v.id, title: v.title, url: v.url, thumbnail_url: v.thumbnail_url || '' })),
                      }); 
                      setActiveForm('spec'); 
                      scrollToForm(); 
                    }} className="flex-1 rounded-lg bg-pink-500/20 py-2 text-pink-200"><Edit className="mx-auto h-4 w-4" /></button>
                    <button onClick={() => removeItem('specializations', spec.id)} className="flex-1 rounded-lg bg-red-500/20 py-2 text-red-200"><Trash2 className="mx-auto h-4 w-4" /></button>
                  </div>
                  <button onClick={() => { setSelectedSpec(spec.id); setSelectedClient(null); }} className="w-full rounded-none bg-pink-600/40 px-4 py-3 font-bold text-pink-200 hover:bg-pink-600/60 transition-colors flex items-center justify-center gap-2">
                    <span>الدخول إلى القسم</span>
                    <svg className="h-5 w-5 rotate-180" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M14 5l7 7m0 0l-7 7m7-7H3" />
                    </svg>
                  </button>
                </div>
              ))}</div>
              {activeForm === 'spec' && (
                <form onSubmit={saveSpec} className="mt-6 grid gap-4 rounded-2xl border border-gray-600/50 bg-gray-700/30 p-5">
                  <input value={specForm.name} onChange={e => setSpecForm({ ...specForm, name: e.target.value })} placeholder="اسم القسم" className="rounded-xl bg-gray-800/50 p-4" required />
                  <input value={specForm.name_en} onChange={e => setSpecForm({ ...specForm, name_en: e.target.value })} placeholder="اسم القسم (إنجليزي)" className="rounded-xl bg-gray-800/50 p-4" />
                  <textarea value={specForm.description} onChange={e => setSpecForm({ ...specForm, description: e.target.value })} placeholder="وصف القسم" rows={3} className="rounded-xl bg-gray-800/50 p-4" />
                  <textarea value={specForm.description_en} onChange={e => setSpecForm({ ...specForm, description_en: e.target.value })} placeholder="وصف القسم (إنجليزي)" rows={3} className="rounded-xl bg-gray-800/50 p-4" />
                  {/* خيار أولوية الظهور في القسم الرئيسي */}
                  <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-4">
                    <label className="flex items-start sm:items-center gap-3 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={Boolean(specForm.is_priority)}
                        onChange={e => setSpecForm({ ...specForm, is_priority: e.target.checked })}
                        className="mt-1 sm:mt-0 h-5 w-5 rounded border-gray-600 bg-gray-800 text-amber-500 focus:ring-amber-400 focus:ring-offset-gray-900 cursor-pointer"
                      />
                      <div className="flex-1">
                        <div className="flex items-center gap-2">
                          <span className="font-bold text-amber-200 text-sm">
                            ⭐ إعطاء أولوية لظهور عناصر هذا القسم في الواجهة الرئيسية
                          </span>
                          {specForm.is_priority && (
                            <span className="rounded-full bg-amber-500/20 px-2 py-0.5 text-[10px] font-extrabold text-amber-300 border border-amber-500/40">
                              مفعّل
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-gray-300 mt-1">
                          عند تفعيل هذا الخيار، ستظهر أعمال ومشاريع هذا القسم في بداية القسم الرئيسي وقائمة (الكل) قبل باقي الأقسام.
                        </p>
                      </div>
                    </label>
                  </div>

                  <input type="file" accept="image/*" onChange={e => e.target.files?.[0] && uploadImage(e.target.files[0], 'spec')} className="rounded-xl bg-gray-800/50 p-3" />
                  
                  {/* فيديوهات Google Drive للقسم */}
                  <div className="grid grid-cols-1 gap-3 rounded-xl bg-gray-800/30 p-4 border border-gray-700/50">
                    <div className="flex items-center justify-between text-xs">
                      <label className="font-semibold text-gray-200 flex items-center gap-1.5">
                        <Play className="h-3.5 w-3.5 text-pink-400 fill-current" />
                        <span>فيديو Google Drive الرئيسي للقسم:</span>
                      </label>
                      {specForm.drive_url && (
                        <a
                          href={specForm.drive_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 rounded-lg bg-blue-500/10 px-2 py-1 text-xs text-blue-300 hover:bg-blue-500/20 transition-colors"
                        >
                          <ExternalLink className="h-3 w-3" />
                          <span>معاينة الرابط الحالي</span>
                        </a>
                      )}
                    </div>

                    {/* عنوان الفيديو الأول للقسم */}
                    <div>
                      <label className="block text-xs text-gray-400 mb-1">
                        عنوان الفيديو الأول (اختياري - يظهر على الكفر):
                      </label>
                      <input
                        type="text"
                        value={specForm.primary_title}
                        onChange={e => setSpecForm({ ...specForm, primary_title: e.target.value })}
                        placeholder="مثلاً: استعراض أعمال هذا القسم"
                        className="w-full rounded-xl bg-gray-800/80 border border-gray-700 p-3 text-sm text-white placeholder-gray-500 focus:border-pink-500 focus:outline-none"
                      />
                    </div>

                    {/* رابط الفيديو للقسم */}
                    <div>
                      <label className="block text-xs text-gray-400 mb-1">
                        رابط الفيديو في Google Drive:
                      </label>
                      <input
                        type="url"
                        value={specForm.drive_url}
                        onChange={e => setSpecForm({ ...specForm, drive_url: e.target.value })}
                        placeholder="https://drive.google.com/file/d/1.../view?usp=sharing"
                        className="w-full rounded-xl bg-gray-800/80 border border-gray-700 p-3.5 text-sm text-white placeholder-gray-500 focus:border-pink-500 focus:outline-none"
                      />
                    </div>
                    
                    {/* كفر الفيديو الرئيسي للتخصص - رفع مباشر من الجهاز */}
                    <VideoCoverField
                      label="صورة كفر الفيديو الرئيسي (اختياري)"
                      sublabel="يُفضل صورة طولية بمقاس 9:16 كالريلز"
                      coverUrl={specForm.primary_thumbnail_url}
                      onChange={url => setSpecForm({ ...specForm, primary_thumbnail_url: url })}
                      idPrefix="spec-primary-cover"
                    />

                    <div className="flex items-center justify-between mt-2">
                      <span className="text-sm text-gray-400">فيديوهات إضافية:</span>
                      <button
                        type="button"
                        onClick={() => setSpecForm({
                          ...specForm,
                          additional_videos: [
                            ...(specForm.additional_videos || []),
                            { id: `vid_${Date.now()}`, title: '', url: '', thumbnail_url: '' }
                          ]
                        })}
                        className="flex items-center gap-1.5 rounded-lg bg-pink-500/20 px-3 py-1.5 text-xs font-medium text-pink-200 hover:bg-pink-500/30 transition-colors"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        <span>إضافة فيديو</span>
                      </button>
                    </div>

                    {(specForm.additional_videos || []).map((vid, idx) => (
                      <div key={vid.id || idx} className="flex flex-col gap-2 mt-2 bg-gray-800/50 p-2 rounded-xl border border-gray-700">
                        <div className="flex items-center gap-2">
                          <input
                            type="text"
                            value={vid.title || ''}
                            onChange={e => {
                              const updated = [...(specForm.additional_videos || [])];
                              updated[idx] = { ...updated[idx], title: e.target.value };
                              setSpecForm({ ...specForm, additional_videos: updated });
                            }}
                            placeholder="عنوان الفيديو (مثلاً: استعراض تفصيلي)"
                            className="w-1/3 rounded-lg bg-gray-900/80 border border-gray-700 p-2 text-xs text-white"
                          />
                          <input
                            type="url"
                            value={vid.url}
                            onChange={e => {
                              const updated = [...(specForm.additional_videos || [])];
                              updated[idx] = { ...updated[idx], url: e.target.value };
                              setSpecForm({ ...specForm, additional_videos: updated });
                            }}
                            placeholder="رابط الفيديو في درايف https://drive.google.com/file/d/..."
                            className="flex-1 rounded-lg bg-gray-900/80 border border-gray-700 p-2 text-xs text-white"
                          />
                        </div>
                        {/* كفر الفيديو الإضافي للتخصص - رفع مباشر من الجهاز */}
                        <VideoCoverField
                          label={`كفر الفيديو #${idx + 2} (اختياري)`}
                          sublabel="يُفضل صورة طولية بمقاس 9:16"
                          coverUrl={vid.thumbnail_url}
                          onChange={url => {
                            const updated = [...(specForm.additional_videos || [])];
                            updated[idx] = { ...updated[idx], thumbnail_url: url };
                            setSpecForm({ ...specForm, additional_videos: updated });
                          }}
                          idPrefix={`spec-add-cover-${idx}`}
                        />
                        <div className="flex items-center justify-end gap-2">
                          {vid.url && (
                            <a
                              href={vid.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="p-1.5 text-blue-400 hover:text-blue-300"
                              title="تجربة الرابط"
                            >
                              <ExternalLink className="h-3.5 w-3.5" />
                            </a>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              const updated = (specForm.additional_videos || []).filter((_, i) => i !== idx);
                              setSpecForm({ ...specForm, additional_videos: updated });
                            }}
                            className="p-1.5 text-red-400 hover:text-red-300 hover:bg-red-500/10 rounded-lg"
                            title="حذف الفيديو"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>

                  {uploading && <div className="text-sm text-pink-300">جارٍ الرفع...</div>}
                  
                  <div className="grid grid-cols-2 gap-3">
                    <button type="submit" className="rounded-xl bg-pink-600 p-4">
                      {editingSpec ? 'تحديث' : 'إضافة'}
                    </button>
                    <button type="button" onClick={resetForms} className="rounded-xl bg-gray-700 p-4">
                      إغلاق
                    </button>
                  </div>
                </form>
              )}
            </div>
          )}

          {selectedSpec && !selectedClient && (
            <div>
              <div className="mb-6 flex items-center justify-between">
                <h2 className="text-3xl font-bold text-green-300">العملاء - {specializations.find(s => s.id === selectedSpec)?.name}</h2>
                <button onClick={() => { resetForms(); setClientForm(v => ({ ...v, specialization_id: selectedSpec })); setActiveForm('client'); scrollToForm(); }} className="rounded-xl bg-green-500/20 px-4 py-2 text-green-200">إضافة عميل</button>
              </div>
              <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">{filteredClients.map(client => (
                <div key={client.id} className="overflow-hidden rounded-2xl border border-gray-600/50 bg-gray-700/30 flex flex-col">
                  <button onClick={() => setSelectedClient(client.id)} className="w-full text-right flex-grow">
                    <div className="relative aspect-square">
                      {(client.image_url || client.logo_url) ? <img src={client.image_url || client.logo_url || undefined} alt={client.name} className="h-full w-full object-cover" /> : <div className="h-full w-full bg-gray-800/50" />}
                      <div className="absolute inset-0 bg-gradient-to-t from-black/70 to-transparent" />
                      <div className="absolute bottom-0 left-0 right-0 p-3"><h3 className="line-clamp-2 font-bold">{client.name}</h3></div>
                    </div>
                  </button>
                  <div className="flex gap-2 p-3">
                    <button onClick={() => { setEditingClient(client.id); setClientForm({ specialization_id: client.specialization_id, name: client.name, name_en: client.name_en || '', description: client.description || '', description_en: client.description_en || '', image_url: client.image_url || '', project_url: client.project_url || '', logo_url: client.logo_url || '' }); setActiveForm('client'); scrollToForm(); }} className="flex-1 rounded-lg bg-green-500/20 py-2 text-green-200"><Edit className="mx-auto h-4 w-4" /></button>
                    <button onClick={() => removeItem('clients', client.id)} className="flex-1 rounded-lg bg-red-500/20 py-2 text-red-200"><Trash2 className="mx-auto h-4 w-4" /></button>
                  </div>
                  <button onClick={() => setSelectedClient(client.id)} className="w-full rounded-none bg-green-600/40 px-4 py-3 font-bold text-green-200 hover:bg-green-600/60 transition-colors flex items-center justify-center gap-2">
                    <span>الدخول إلى محتوى العميل</span>
                    <svg className="h-5 w-5 rotate-180" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M14 5l7 7m0 0l-7 7m7-7H3" />
                    </svg>
                  </button>
                </div>
              ))}</div>
              {activeForm === 'client' && (
                <form onSubmit={saveClient} className="mt-6 grid gap-4 rounded-2xl border border-gray-600/50 bg-gray-700/30 p-5">
                  <input value={clientForm.name} onChange={e => setClientForm({ ...clientForm, name: e.target.value })} placeholder="اسم العمل أو العميل" className="rounded-xl bg-gray-800/50 p-4" required />
                  <input value={clientForm.name_en} onChange={e => setClientForm({ ...clientForm, name_en: e.target.value })} placeholder="اسم العمل أو العميل (إنجليزي)" className="rounded-xl bg-gray-800/50 p-4" />
                  <textarea value={clientForm.description} onChange={e => setClientForm({ ...clientForm, description: e.target.value })} placeholder="وصف العمل" rows={3} className="rounded-xl bg-gray-800/50 p-4" />
                  <textarea value={clientForm.description_en} onChange={e => setClientForm({ ...clientForm, description_en: e.target.value })} placeholder="وصف العمل (إنجليزي)" rows={3} className="rounded-xl bg-gray-800/50 p-4" />
                  <input value={clientForm.project_url} onChange={e => setClientForm({ ...clientForm, project_url: e.target.value })} placeholder="رابط المشروع" className="rounded-xl bg-gray-800/50 p-4" />
                  <div className="grid gap-3 rounded-xl border border-gray-600/50 p-4">
                    <label htmlFor="client-logo-url" className="text-sm font-bold text-green-200">شعار العميل على الصفحة الرئيسية</label>
                    <p className="text-xs text-gray-300">ارفع الشعار أو أضف رابط صورة HTTPS مباشر. رفع صورة الغلاف لا يضيف شعارًا لقسم عملائنا.</p>
                    <input id="client-logo-url" value={clientForm.logo_url} onChange={e => setClientForm({ ...clientForm, logo_url: e.target.value })} placeholder="رابط الشعار" className="w-full rounded-xl bg-gray-800/50 p-3" />
                    <label htmlFor="client-logo-file" className="text-sm text-gray-200">رفع ملف الشعار</label>
                    <input id="client-logo-file" type="file" accept="image/*" disabled={uploading} onChange={e => e.target.files?.[0] && uploadImage(e.target.files[0], 'client-logo')} className="w-full rounded-xl bg-gray-800/50 p-3" />
                  </div>
                  <label htmlFor="client-cover-file" className="text-sm text-gray-200">رفع صورة الغلاف للعمل</label>
                  <input id="client-cover-file" type="file" accept="image/*" disabled={uploading} onChange={e => e.target.files?.[0] && uploadImage(e.target.files[0], 'client')} className="w-full rounded-xl bg-gray-800/50 p-3" />
                  {uploading && <div className="text-sm text-green-300">جارٍ الرفع...</div>}
                  <div className="grid grid-cols-2 gap-3">
                    <button type="submit" disabled={uploading} className="rounded-xl bg-green-600 p-4 disabled:opacity-50">{editingClient ? 'تحديث' : 'إضافة'}</button>
                    <button type="button" onClick={resetForms} className="rounded-xl bg-gray-700 p-4">إغلاق</button>
                  </div>
                </form>
              )}
            </div>
          )}

          {selectedClient && (
            <div>
              <div className="mb-6 flex items-center justify-between">
                <h2 className="text-3xl font-bold text-orange-300">محتوى العميل - {clients.find(c => c.id === selectedClient)?.name}</h2>
                <button onClick={() => { resetForms(); setContentForm(v => ({ ...v, client_id: selectedClient })); setActiveForm('content'); scrollToForm(); }} className="rounded-xl bg-orange-500/20 px-4 py-2 text-orange-200">إضافة محتوى</button>
              </div>
              <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">{filteredContents.map(item => <div key={item.id} className="overflow-hidden rounded-2xl border border-gray-600/50 bg-gray-700/30"><div className="relative aspect-square">{item.image_url ? <><img src={item.image_url} alt={item.title} className="h-full w-full object-cover cursor-pointer hover:opacity-90 transition-opacity" onClick={() => setZoomedImage(item.image_url)} /><button onClick={() => setZoomedImage(item.image_url)} className="absolute top-2 right-2 bg-black/30 hover:bg-black/50 backdrop-blur-sm p-2 rounded-lg transition-all opacity-0 hover:opacity-100 group-hover:opacity-100"><ZoomIn className="h-4 w-4 text-white" /></button></> : <div className="h-full w-full bg-gray-800/50" />}<div className="absolute inset-0 bg-gradient-to-t from-black/70 to-transparent" /><div className="absolute bottom-0 left-0 right-0 p-3"><h3 className="line-clamp-2 font-bold">{item.title}</h3><p className="mt-1 text-xs text-gray-400">{item.content_type}</p></div></div><div className="flex gap-2 p-3"><button onClick={() => { setEditingContent(item.id); setContentForm({ client_id: item.client_id, title: item.title, description: item.description || '', image_url: item.image_url || '', video_url: item.video_url || '', is_vertical_video: item.is_vertical_video !== false, content_type: item.content_type || 'image' }); setActiveForm('content'); scrollToForm(); }} className="flex-1 rounded-lg bg-orange-500/20 py-2 text-orange-200"><Edit className="mx-auto h-4 w-4" /></button><button onClick={() => removeItem('client_content', item.id)} className="flex-1 rounded-lg bg-red-500/20 py-2 text-red-200"><Trash2 className="mx-auto h-4 w-4" /></button></div></div>)}</div>
              {activeForm === 'content' && <form onSubmit={saveContent} className="mt-6 grid gap-4 rounded-2xl border border-gray-600/50 bg-gray-700/30 p-5"><input value={contentForm.title} onChange={e => setContentForm({ ...contentForm, title: e.target.value })} placeholder="عنوان المحتوى (اختياري)" className="rounded-xl bg-gray-800/50 p-4" /><textarea value={contentForm.description} onChange={e => setContentForm({ ...contentForm, description: e.target.value })} placeholder="وصف المحتوى (اختياري)" rows={3} className="rounded-xl bg-gray-800/50 p-4" /><select value={contentForm.content_type} onChange={e => setContentForm({ ...contentForm, content_type: e.target.value as 'image' | 'video' | 'text' })} className="rounded-xl bg-gray-800/50 p-4"><option value="image">صورة</option><option value="video">فيديو</option><option value="text">نص</option></select>{contentForm.content_type === 'image' && <input type="file" accept="image/*" onChange={e => e.target.files?.[0] && uploadImage(e.target.files[0], 'content')} className="rounded-xl bg-gray-800/50 p-3" />}{contentForm.content_type === 'video' && <><input value={contentForm.video_url} onChange={e => setContentForm({ ...contentForm, video_url: e.target.value })} placeholder="رابط الفيديو" className="rounded-xl bg-gray-800/50 p-4" /><label className="flex items-center gap-3 rounded-xl bg-gray-800/50 p-4 cursor-pointer hover:bg-gray-700/50 transition-colors"><input type="checkbox" checked={!contentForm.is_vertical_video} onChange={e => setContentForm({ ...contentForm, is_vertical_video: !e.target.checked })} className="w-5 h-5 rounded text-orange-500 bg-gray-900 border-gray-600 focus:ring-orange-500 focus:ring-offset-gray-800" /><span className="text-gray-200 font-medium">هذا الفيديو عرضي (16:9)</span></label></>}{uploading && <div className="text-sm text-orange-300">جارٍ الرفع...</div>}<div className="grid grid-cols-2 gap-3"><button type="submit" className="rounded-xl bg-orange-600 p-4">{editingContent ? 'تحديث' : 'إضافة'}</button><button type="button" onClick={resetForms} className="rounded-xl bg-gray-700 p-4">إغلاق</button></div></form>}
            </div>
          )}



        </div>

        {/* إعدادات الموقع */}
        <div className="mt-12">
          <div className="mb-6 flex items-center justify-between">
            <div>
              <h2 className="text-3xl font-bold text-purple-300">إعدادات الموقع</h2>
              <p className="mt-2 text-sm text-gray-400">إعدادات عامة للموقع مثل فيديوهات الهيرو الرئيسي.</p>
            </div>
            <button
              onClick={() => { resetForms(); setActiveForm('settings'); scrollToForm(); }}
              className="rounded-xl bg-purple-500/20 px-4 py-2 text-purple-200"
            >
              تعديل الإعدادات
            </button>
          </div>

          {activeForm === 'settings' && (
            <form onSubmit={saveSettings} className="mt-6 grid gap-5 rounded-2xl border border-gray-600/50 bg-gray-700/30 p-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-gray-600/50 pb-3">
                <div>
                  <h3 className="text-lg font-bold text-purple-200">فيديوهات قالب الهاتف في قسم الهيرو</h3>
                  <p className="mt-1 text-xs text-gray-300">
                    أضف فيديو أو أكثر مع كفر مخصص لكل فيديو. عند إضافة أكثر من فيديو، <strong className="text-emerald-400">سيظهر للزائر فيديو مختلف في كل مرة</strong> يفتح فيها الصفحة تلقائياً!
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-xs px-3 py-1 rounded-full bg-purple-500/20 text-purple-300 font-semibold border border-purple-500/30">
                    {settingsForm.phone_videos.length} {settingsForm.phone_videos.length > 1 ? 'فيديوهات' : 'فيديو'}
                  </span>
                </div>
              </div>

              {/* قائمة الفيديوهات */}
              <div className="space-y-4">
                {settingsForm.phone_videos.map((videoItem, idx) => (
                  <div key={videoItem.id || idx} className="p-4 rounded-xl bg-gray-800/70 border border-gray-600/70 space-y-4">
                    <div className="flex items-center justify-between border-b border-gray-700 pb-2.5">
                      <div className="flex items-center gap-2.5">
                        <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-purple-600 text-white text-xs font-bold shadow">
                          {idx + 1}
                        </span>
                        <input
                          type="text"
                          value={videoItem.title || ''}
                          onChange={(e) => {
                            const newVideos = [...settingsForm.phone_videos];
                            newVideos[idx] = { ...newVideos[idx], title: e.target.value };
                            setSettingsForm({ ...settingsForm, phone_videos: newVideos });
                          }}
                          placeholder={`عنوان اختياري (مثال: فيديو ${idx + 1})`}
                          className="bg-gray-900/50 text-sm font-semibold text-gray-100 placeholder-gray-500 rounded-lg px-3 py-1 border border-gray-700 focus:border-purple-500 focus:outline-none"
                        />
                      </div>

                      {settingsForm.phone_videos.length > 1 && (
                        <button
                          type="button"
                          onClick={() => {
                            const newVideos = settingsForm.phone_videos.filter((_, i) => i !== idx);
                            setSettingsForm({ ...settingsForm, phone_videos: newVideos });
                          }}
                          className="flex items-center gap-1 text-xs text-red-400 hover:text-red-300 hover:bg-red-500/20 px-2.5 py-1.5 rounded-lg transition-colors"
                          title="حذف هذا الفيديو"
                        >
                          <Trash2 className="w-4 h-4" />
                          <span>حذف الفيديو</span>
                        </button>
                      )}
                    </div>

                    {/* رابط الفيديو */}
                    <div>
                      <label className="block mb-1.5 text-xs font-medium text-gray-300">
                        رابط الفيديو #{idx + 1} (Google Drive أو MP4 مباشر)
                      </label>
                      <input
                        value={videoItem.video_url}
                        onChange={(e) => {
                          const newVideos = [...settingsForm.phone_videos];
                          newVideos[idx] = { ...newVideos[idx], video_url: e.target.value };
                          setSettingsForm({ ...settingsForm, phone_videos: newVideos });
                        }}
                        placeholder="https://drive.google.com/file/d/... أو https://example.com/video.mp4"
                        className="w-full rounded-xl bg-gray-900/60 p-3.5 text-white text-sm border border-gray-600 focus:border-purple-500 focus:outline-none"
                      />
                    </div>

                    {/* كفر الفيديو مع التحويل لـ WebP */}
                    <div>
                      <VideoCoverField
                        label={`كفر مخصص للفيديو #${idx + 1} (Poster Cover)`}
                        sublabel="يتم رفعه وضغطه تلقائياً لصيغة WebP خفيفة وفائقة السرعة بمقاس 9:16"
                        coverUrl={videoItem.cover_url || ''}
                        onChange={(url) => {
                          const newVideos = [...settingsForm.phone_videos];
                          newVideos[idx] = { ...newVideos[idx], cover_url: url };
                          setSettingsForm({ ...settingsForm, phone_videos: newVideos });
                        }}
                        idPrefix={`settings-phone-cover-${idx}`}
                      />
                    </div>
                  </div>
                ))}
              </div>

              {/* زر إضافة فيديو آخر */}
              <button
                type="button"
                onClick={() => {
                  setSettingsForm(prev => ({
                    ...prev,
                    phone_videos: [
                      ...prev.phone_videos,
                      {
                        id: `v-${Date.now()}-${prev.phone_videos.length}`,
                        video_url: '',
                        cover_url: '',
                        title: `فيديو ${prev.phone_videos.length + 1}`
                      }
                    ]
                  }));
                }}
                className="flex items-center justify-center gap-2 w-full py-3.5 px-4 rounded-xl border-2 border-dashed border-purple-500/50 bg-purple-500/10 hover:bg-purple-500/20 text-purple-200 text-sm font-bold transition-all hover:scale-[1.005]"
              >
                <Plus className="w-5 h-5" />
                <span>+ إضافة فيديو آخر لقالب الهاتف (لتغيير الفيديو في كل زيارة)</span>
              </button>

              {settingsForm.phone_videos.length > 1 && (
                <div className="p-3.5 bg-purple-950/40 border border-purple-800/60 rounded-xl text-xs text-purple-200 flex items-start sm:items-center gap-2.5">
                  <Sparkles className="w-4 h-4 text-purple-400 flex-shrink-0 mt-0.5 sm:mt-0" />
                  <span>
                    <strong>نظام التدوير الذكي مفعّل:</strong> عند وجود {settingsForm.phone_videos.length} فيديوهات، سيتم التبديل بينها بشكل تلقائي بحيث يرى كل زائر أو عند كل إعادة تحميل فيديو مختلفاً وجذاباً!
                  </span>
                </div>
              )}

              <div className="grid grid-cols-2 gap-3 pt-2">
                <button type="submit" className="rounded-xl bg-purple-600 hover:bg-purple-500 p-4 font-bold text-white transition-colors shadow-lg shadow-purple-600/30">
                  حفظ جميع الفيديوهات
                </button>
                <button type="button" onClick={resetForms} className="rounded-xl bg-gray-700 hover:bg-gray-600 p-4 font-medium text-gray-200 transition-colors">
                  إغلاق
                </button>
              </div>
            </form>
          )}

          {/* المعاينة الحالية للفيديوهات */}
          {((storeSettings?.theme_settings?.phone_videos && storeSettings.theme_settings.phone_videos.length > 0) || storeSettings?.phone_video_url) && (
            <div className="mt-4 p-5 rounded-xl border border-gray-600/50 bg-gray-800/30 space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-sm font-bold text-gray-200">فيديوهات الهاتف المعتمدة حالياً:</p>
                  <p className="text-xs text-gray-400">
                    {Array.isArray(storeSettings?.theme_settings?.phone_videos) && storeSettings.theme_settings.phone_videos.length > 1
                      ? `✨ مفعّل تدوير تلقائي بين ${storeSettings.theme_settings.phone_videos.length} فيديوهات (يظهر فيديو مختلف في كل مرة)`
                      : 'فيديو واحد مفعّل'}
                  </p>
                </div>
              </div>

              {Array.isArray(storeSettings?.theme_settings?.phone_videos) && storeSettings.theme_settings.phone_videos.length > 0 ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {storeSettings.theme_settings.phone_videos.map((vid, i) => (
                    <div key={vid.id || i} className="flex items-center gap-3 p-3 rounded-xl bg-gray-900/60 border border-gray-700">
                      {vid.cover_url ? (
                        <img
                          src={vid.cover_url}
                          alt={vid.title || `فيديو ${i + 1}`}
                          className="w-12 h-20 object-cover rounded-lg border border-gray-600 shrink-0"
                          referrerPolicy="no-referrer"
                        />
                      ) : (
                        <div className="w-12 h-20 bg-gray-800 rounded-lg flex items-center justify-center border border-gray-700 shrink-0">
                          <Play className="w-4 h-4 text-gray-500" />
                        </div>
                      )}
                      <div className="overflow-hidden space-y-1">
                        <span className="text-xs font-bold text-purple-300 block truncate">
                          {vid.title || `فيديو #${i + 1}`}
                        </span>
                        <a
                          href={vid.video_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-[11px] text-accent hover:underline break-all line-clamp-2 block"
                        >
                          {vid.video_url}
                        </a>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="flex items-center justify-between gap-4">
                  <a
                    href={storeSettings?.phone_video_url || '#'}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-accent hover:underline text-xs break-all"
                  >
                    {storeSettings?.phone_video_url}
                  </a>
                  {(storeSettings?.theme_settings?.phone_video_cover_url || (storeSettings as any)?.phone_video_cover_url) && (
                    <img
                      src={storeSettings?.theme_settings?.phone_video_cover_url || (storeSettings as any)?.phone_video_cover_url}
                      alt="كفر"
                      className="w-12 h-20 object-cover rounded-lg border border-gray-600"
                      referrerPolicy="no-referrer"
                    />
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        {activeForm === 'customers' && (
          <div className="mt-12">
            <div>
              <div className="mb-8 flex items-center justify-between">
                <div>
                  <h2 className="text-3xl font-bold text-accent">بيانات العملاء</h2>
                  <p className="mt-2 text-sm text-gray-400">جميع طلبات التعاون التي تم إرسالها من خلال الموقع.</p>
                </div>
                <button
                  onClick={exportCustomersToCSV}
                  className="flex items-center gap-2 rounded-xl bg-accent px-6 py-3 font-bold text-white shadow-lg shadow-accent/20 transition-all hover:-translate-y-0.5 active:scale-95"
                >
                  <Download className="h-5 w-5" />
                  تصدير البيانات (CSV)
                </button>
              </div>

              <div className="overflow-x-auto rounded-2xl border border-gray-700/50 bg-gray-900/50">
                <table className="w-full text-right">
                  <thead>
                    <tr className="border-b border-gray-700/50 bg-gray-800/30">
                      <th className="px-6 py-4 text-sm font-bold text-gray-300">الاسم</th>
                      <th className="px-6 py-4 text-sm font-bold text-gray-300">رقم الهاتف</th>
                      <th className="px-6 py-4 text-sm font-bold text-gray-300">الخدمات</th>
                      <th className="px-6 py-4 text-sm font-bold text-gray-300">التاريخ</th>
                      <th className="px-6 py-4 text-sm font-bold text-gray-300">الإجراءات</th>
                    </tr>
                  </thead>
                  <tbody>
                    {customerRequests.length > 0 ? (
                      customerRequests.map((req) => (
                        <tr key={req.id} className="border-b border-gray-800/30 transition-colors hover:bg-white/5">
                          <td className="px-6 py-4 font-medium text-white">{req.name}</td>
                          <td className="px-6 py-4 font-mono text-gray-300" dir="ltr">{req.phone}</td>
                          <td className="px-6 py-4">
                            <div className="flex flex-wrap gap-1">
                              {Array.isArray(req.selected_services) ? req.selected_services.map((s: string, i: number) => (
                                <span key={i} className="rounded-md bg-accent/10 px-2 py-0.5 text-[10px] font-bold text-accent border border-accent/20">
                                  {s}
                                </span>
                              )) : req.selected_services}
                            </div>
                          </td>
                          <td className="px-6 py-4 text-xs text-gray-400">
                            {new Date(req.created_at).toLocaleString('ar-EG')}
                          </td>
                          <td className="px-6 py-4">
                            <button
                              onClick={() => removeItem('collaboration_requests', req.id)}
                              className="rounded-lg bg-red-500/10 p-2 text-red-500 hover:bg-red-500/20 transition-colors"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </td>
                        </tr>
                      ))
                    ) : (
                      <tr>
                        <td colSpan={5} className="px-6 py-12 text-center text-gray-500">لا توجد بيانات متاحة حالياً</td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}
      </div>

      <div className="border-t border-gray-700/50 bg-gray-900/50 mt-auto">
        <div className="container mx-auto p-6 flex flex-col items-center justify-center">
          <button
            onClick={() => { setActiveForm('customers'); setSelectedPage(null); setSelectedSpec(null); setSelectedClient(null); }}
            className={`flex items-center gap-2 px-6 py-3 rounded-lg transition-all font-bold ${activeForm === 'customers' ? 'bg-accent/20 text-accent' : 'bg-gray-700/30 text-gray-300 hover:text-white hover:bg-gray-700/50'}`}
          >
            <Users className="w-5 h-5" />
            بيانات العملاء
          </button>
        </div>
      </div>

      {zoomedImage && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm"
          onClick={() => setZoomedImage(null)}
        >
          <div className="relative max-w-4xl max-h-[90vh] w-full h-full flex items-center justify-center p-4">
            <img
              src={zoomedImage}
              alt="Zoomed"
              className="max-w-full max-h-full object-contain rounded-lg"
              onClick={(e) => e.stopPropagation()}
            />
            <button
              onClick={() => setZoomedImage(null)}
              className="absolute top-4 right-4 bg-white/10 hover:bg-white/20 backdrop-blur-sm p-2 rounded-lg transition-all"
            >
              <X className="h-6 w-6 text-white" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
