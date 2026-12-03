import { useEffect, useMemo, useRef, useState } from "react";
import { useRoute } from "wouter";
import { motion, AnimatePresence } from "framer-motion";
import { AlertTriangle, BellRing, ShieldCheck, MessageCircle, Phone, Shield, Lock, QrCode } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

interface FoundResponse {
  success: boolean;
  reported?: boolean;
  message?: string;
  owner_name?: string;
  phone?: string;
  whatsapp_enabled?: boolean;
  whatsapp_number?: string;
  owner_phone?: string;
  owner_contact_available?: boolean;
  anther_number?: string;
  code?: string;
}

interface TurnstileApi {
  render: (
    container: HTMLElement,
    options: {
      sitekey: string;
      callback: (token: string) => void;
      "expired-callback": () => void;
      "error-callback": () => void;
    },
  ) => string;
  reset: (widgetId?: string) => void;
}

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

const PUBLIC_API_BASE = "https://imei-safe.me";

function getFoundApiUrls(token: string, suffix = "") {
  const encodedToken = encodeURIComponent(token);
  const sameOriginUrl = `/api/found/${encodedToken}${suffix}`;
  const publicUrl = `${PUBLIC_API_BASE}/api/found/${encodedToken}${suffix}`;

  return sameOriginUrl === publicUrl ? [publicUrl] : [sameOriginUrl, publicUrl];
}

export default function FoundPhone() {
  const [match, params] = useRoute("/found/:token");
  const token = useMemo(() => {
    const rawToken = params?.token?.trim();
    if (!rawToken) return "";

    try {
      const decodedToken = decodeURIComponent(rawToken);
      const urlMatch = decodedToken.match(/\/found\/([^/?#]+)/);
      return urlMatch?.[1] || decodedToken;
    } catch {
      return rawToken;
    }
  }, [params?.token]);
  const [status, setStatus] = useState<"loading" | "error" | "not-found" | "safe" | "reported">("loading");
  const [data, setData] = useState<FoundResponse | null>(null);
  const [errorMessage, setErrorMessage] = useState<string>("");
  const [contactStatus, setContactStatus] = useState<"idle" | "sending" | "sent">("idle");
  const [showOwnerContactOptions, setShowOwnerContactOptions] = useState(false);
  const [finderPhone, setFinderPhone] = useState("");
  const [captchaToken, setCaptchaToken] = useState("");
  const captchaContainerRef = useRef<HTMLDivElement>(null);
  const captchaWidgetIdRef = useRef<string | null>(null);
  const { toast } = useToast();
  const ownerNumber = data?.owner_phone?.trim() || data?.anther_number?.trim() || "";

  useEffect(() => {
    if (!data || ownerNumber) return;

    const siteKey = import.meta.env.VITE_TURNSTILE_SITE_KEY as string | undefined;
    if (!siteKey || !captchaContainerRef.current) return;

    const renderCaptcha = () => {
      if (!window.turnstile || !captchaContainerRef.current || captchaWidgetIdRef.current) return;

      captchaWidgetIdRef.current = window.turnstile.render(captchaContainerRef.current, {
        sitekey: siteKey,
        callback: setCaptchaToken,
        "expired-callback": () => setCaptchaToken(""),
        "error-callback": () => setCaptchaToken(""),
      });
    };

    if (window.turnstile) {
      renderCaptcha();
      return;
    }

    const script = document.createElement("script");
    script.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
    script.async = true;
    script.defer = true;
    script.addEventListener("load", renderCaptcha);
    document.head.appendChild(script);

    return () => {
      script.removeEventListener("load", renderCaptcha);
      captchaWidgetIdRef.current = null;
      setCaptchaToken("");
    };
  }, [data, ownerNumber]);

  useEffect(() => {
    if (!token) {
      setStatus("not-found");
      return;
    }

    const controller = new AbortController();

    const loadFoundData = async () => {
      let lastError: Error | null = null;
      const urls = getFoundApiUrls(token);

      for (let index = 0; index < urls.length; index++) {
        const url = urls[index];
        try {
          const response = await fetch(url, {
            method: "GET",
            signal: controller.signal,
          });

          if (!response.ok) {
            if (response.status === 404 && index < urls.length - 1) {
              continue;
            }

            const json = await response.json().catch(() => null) as { message?: string; error?: string } | null;
            throw new Error(json?.message || json?.error || (response.status === 404 ? "not-found" : "network-error"));
          }

          const json: FoundResponse = await response.json();
          setData(json);

          if (json.success) {
            if (json.reported === true) {
              setStatus("reported");
              return;
            }
            if (json.reported === false) {
              setStatus("safe");
              return;
            }
          }

          throw new Error(json.message || "not-found");
        } catch (error) {
          if (error instanceof DOMException && error.name === "AbortError") {
            throw error;
          }
          lastError = error instanceof Error ? error : new Error("network-error");
        }
      }

      throw lastError || new Error("network-error");
    };

    loadFoundData()
      .catch((error) => {
        if (error.name === "AbortError") {
          return;
        }

        if (error.message === "not-found") {
          setStatus("not-found");
          return;
        }

        setErrorMessage(error.message || "حدث خطأ غير متوقع");
        setStatus("error");
      });

    return () => controller.abort();
  }, [token]);

  const ownerPhoneHref = useMemo(() => {
    const normalizedOwnerNumber = ownerNumber.replace(/[^0-9+]/g, "");
    return normalizedOwnerNumber ? `tel:${normalizedOwnerNumber}` : "";
  }, [ownerNumber]);

  const ownerWhatsappHref = useMemo(() => {
    const normalizedOwnerNumber = ownerNumber.replace(/[^0-9]/g, "");
    return normalizedOwnerNumber ? `https://wa.me/${normalizedOwnerNumber}` : "";
  }, [ownerNumber]);

  const handleContactOwner = async () => {
    if (!token || contactStatus === "sending") return;

    const normalizedFinderPhone = finderPhone.replace(/[^0-9+]/g, "");
    if (normalizedFinderPhone.replace(/\D/g, "").length < 7) {
      toast({
        title: "رقم الهاتف مطلوب",
        description: "اكتب رقم هاتفك حتى يتمكن المالك من التواصل معك.",
        variant: "destructive",
      });
      return;
    }

    if (!captchaToken) {
      toast({
        title: "التحقق مطلوب",
        description: "أكمل التحقق بأنك لست روبوتًا أولًا.",
        variant: "destructive",
      });
      return;
    }

    setContactStatus("sending");

    try {
      let result: { success?: boolean; message?: string } = {};
      let responseOk = false;
      const urls = getFoundApiUrls(token, "/contact");

      for (let index = 0; index < urls.length; index++) {
        const response = await fetch(urls[index], {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            finderPhone: normalizedFinderPhone,
            captchaToken,
          }),
        });

        result = await response.json().catch(() => ({}));
        responseOk = response.ok && result.success !== false;
        if (responseOk) break;
        if (response.status === 404 && index < urls.length - 1) continue;
        throw new Error(result.message || "تعذر إرسال الإشعار إلى المالك");
      }

      if (!responseOk) {
        throw new Error(result.message || "تعذر إرسال الإشعار إلى المالك");
      }

      setContactStatus("sent");
      setCaptchaToken("");
      toast({
        title: "تم إرسال الإشعار",
        description: "تم إبلاغ مالك الهاتف بأنك عثرت عليه.",
      });
    } catch (error) {
      setContactStatus("idle");
      toast({
        title: "تعذر إرسال الإشعار",
        description: error instanceof Error ? error.message : "يرجى المحاولة مرة أخرى.",
        variant: "destructive",
      });
    }
  };

  return (
    <div className="min-h-screen bg-linear-to-br from-slate-50 via-blue-50 to-slate-50 text-slate-900">
      {/* Header */}
      <header className="sticky top-0 z-50 w-full border-b border-slate-200 bg-white/70 backdrop-blur-md shadow-sm">
        <div className="container mx-auto px-4 py-2 flex justify-start">
          <motion.img
            src="/imei-logo-nobg.png"
            alt="شعار الأمان"
            className="h-14 w-24"
            whileHover={{ rotate: 5, scale: 1.05 }}
            transition={{ type: "spring", stiffness: 400, damping: 10 }}
          />
        </div>
      </header>

      <div className="relative overflow-hidden">
        <div className="pointer-events-none absolute inset-x-0 top-0 h-64 bg-linear-to-b from-blue-100/30 to-transparent" />
        
        <div className="relative mx-auto flex min-h-screen w-full max-w-6xl flex-col items-center px-4 py-6 lg:px-6">
          <motion.div
            initial={{ opacity: 0, y: 30 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.6, ease: "easeOut" }}
            className="flex w-full flex-col gap-8 mt-1"
          >
            <div className="w-full text-center">
              <h1 className="text-3xl font-bold text-slate-900">نتأكد معا من أمان أجهزتك</h1>
              <p className="mt-2 text-sm text-slate-500">منصة موثوقة لحماية الأجهزة من الفقد أو السرقة</p>
            </div>
            {/* LOADING STATE */}
            {status === "loading" && (
              <motion.div 
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                className="flex min-h-[60vh] flex-col items-center justify-center"
              >
                <motion.div 
                  className="flex h-24 w-24 items-center justify-center"
                  animate={{ rotate: 360 }}
                  transition={{ duration: 3, repeat: Infinity, ease: "linear" }}
                >
                  <div className="absolute inset-0 rounded-full border-4 border-slate-200 border-t-blue-600" />
                </motion.div>
                <motion.p 
                  className="mt-8 text-center text-xl font-semibold text-slate-900"
                  initial={{ y: 10, opacity: 0 }}
                  animate={{ y: 0, opacity: 1 }}
                  transition={{ delay: 0.2 }}
                >
                  جارٍ التحقق من حالة الهاتف...
                </motion.p>
                <motion.p 
                  className="mt-3 text-center text-sm text-slate-600"
                  initial={{ y: 10, opacity: 0 }}
                  animate={{ y: 0, opacity: 1 }}
                  transition={{ delay: 0.4 }}
                >
                  يرجى الانتظار قليلاً
                </motion.p>
              </motion.div>
            )}

            {/* ERROR / NOT FOUND STATE */}
            {(status === "error" || status === "not-found") && (
              <motion.div 
                initial={{ opacity: 0, scale: 0.95 }}
                animate={{ opacity: 1, scale: 1 }}
                transition={{ type: "spring", stiffness: 300, damping: 20 }}
                className="mx-auto w-full max-w-2xl"
              >
                <div className="rounded-3xl border border-red-200 bg-white shadow-lg overflow-hidden">
                  <div className="px-8 py-12 text-center bg-linear-to-br from-red-50 to-orange-50 border-b border-red-200">
                    <motion.div 
                      className="flex justify-center mb-6"
                      animate={{ y: [0, -8, 0] }}
                      transition={{ duration: 2, repeat: Infinity }}
                    >
                      <div className="flex h-20 w-20 items-center justify-center rounded-2xl bg-red-100 text-red-600 shadow-lg">
                        <AlertTriangle className="h-10 w-10" />
                      </div>
                    </motion.div>
                    <motion.h1 
                      className="text-3xl font-bold text-red-700"
                      initial={{ y: 20, opacity: 0 }}
                      animate={{ y: 0, opacity: 1 }}
                      transition={{ delay: 0.2 }}
                    >
                      رمز QR غير صالح
                    </motion.h1>
                    <motion.p 
                      className="mt-4 text-red-600 font-medium"
                      initial={{ y: 20, opacity: 0 }}
                      animate={{ y: 0, opacity: 1 }}
                      transition={{ delay: 0.4 }}
                    >
                      {status === "error"
                        ? "يرجى التأكد من أن الرابط صحيح أو المحاولة مرة أخرى لاحقاً."
                        : "تعذر العثور على بيانات هذا الهاتف في قاعدة البيانات."}
                    </motion.p>
                  </div>
                </div>
              </motion.div>
            )}

            {/* SAFE STATUS */}
            {status === "safe" && data && (
              <motion.div 
                initial={{ opacity: 0, y: 30 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.6, ease: "easeOut" }}
                className="w-full"
              >
                {/* Top Status Card */}
                <motion.div
                  initial={{ opacity: 0, y: 20 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: 0.2 }}
                  className="rounded-3xl border border-green-200 bg-white shadow-lg overflow-hidden mb-8"
                >
                  <div className="px-8 py-12 text-center bg-linear-to-br from-green-50 to-emerald-50 border-b border-green-200">
                    <motion.div 
                      className="flex justify-center mb-6"
                      initial={{ scale: 0 }}
                      animate={{ scale: 1 }}
                      transition={{ delay: 0.3, type: "spring", stiffness: 300 }}
                    >
                      <div className="flex h-20 w-20 items-center justify-center rounded-2xl bg-green-100 text-green-600 shadow-lg">
                        <ShieldCheck className="h-10 w-10" />
                      </div>
                    </motion.div>
                    <motion.h1 
                      className="text-3xl font-bold text-green-700"
                      initial={{ y: 20, opacity: 0 }}
                      animate={{ y: 0, opacity: 1 }}
                      transition={{ delay: 0.4 }}
                    >
                      هذا الهاتف غير مسجل به إخطار فقد
                    </motion.h1>
                    <motion.p 
                      className="mt-4 text-slate-600 font-medium"
                      initial={{ y: 20, opacity: 0 }}
                      animate={{ y: 0, opacity: 1 }}
                      transition={{ delay: 0.5 }}
                    >
                      لم يتم تسجيل أي بلاغ فقد أو سرقة لهذا الجهاز
                    </motion.p>
                  </div>
                </motion.div>

                {/* Info Cards */}
                <motion.div 
                  className="grid gap-6 md:grid-cols-2"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  transition={{ delay: 0.4 }}
                >
                  <motion.div
                    whileHover={{ y: -4 }}
                    className="rounded-3xl border border-slate-200 bg-white shadow-md p-8"
                  >
                    <div className="flex items-center gap-3 mb-4">
                      <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-blue-100 text-blue-600">
                        <QrCode className="h-6 w-6" />
                      </div>
                      <h3 className="text-lg font-semibold text-slate-900">معلومات الجهاز</h3>
                    </div>
                    <p className="text-sm text-slate-600 leading-relaxed">
                      جهازك آمن وغير مسجل في قاعدة البيانات. ننصح دائماً بالتحقق من بيانات الجهاز قبل شراء هاتف مستعمل.
                    </p>
                  </motion.div>

                  <motion.div
                    whileHover={{ y: -4 }}
                    className="rounded-3xl border border-slate-200 bg-white shadow-md p-8"
                  >
                    <div className="flex items-center gap-3 mb-4">
                      <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-green-100 text-green-600">
                        <Shield className="h-6 w-6" />
                      </div>
                      <h3 className="text-lg font-semibold text-slate-900">حماية إضافية</h3>
                    </div>
                    <p className="text-sm text-slate-600 leading-relaxed">
                      قم بتسجيل هاتفك الآن لتحصل على حماية كاملة من السرقة والضياع.
                    </p>
                  </motion.div>
                </motion.div>

                {/* Register Promotion Card */}
                <motion.div
                  initial={{ opacity: 0, y: 20 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: 0.6 }}
                  className="mt-8 rounded-3xl border border-blue-200 bg-linear-to-br from-blue-50 to-slate-50 shadow-lg p-10 text-center"
                >
                  <h2 className="text-2xl font-bold text-slate-900 mb-3">
                    سجل هاتفك الآن
                  </h2>
                  <p className="text-slate-600 mb-6 max-w-2xl mx-auto">
                    احم هاتفك من خلال تسجيل IMEI الخاص بك. في حالة فقدانه أو سرقته، يمكن لأي شخص يجده تتبعك بسهولة.
                  </p>
                  <Button className="bg-blue-600 hover:bg-blue-700 text-white rounded-2xl px-8 py-3 font-semibold">
                    ابدأ التسجيل الآن
                  </Button>
                </motion.div>
              </motion.div>
            )}

            {/* REPORTED STATUS */}
            {status === "reported" && data && (
              <motion.div 
                initial={{ opacity: 0, y: 30 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.6, ease: "easeOut" }}
                className="w-full"
              >
                {/* Top Status Card */}
                <motion.div
                  initial={{ opacity: 0, y: 20 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: 0.2 }}
                  className="rounded-3xl border border-red-200 bg-white shadow-lg overflow-hidden mb-8"
                >
                  <div className="px-8 py-12 text-center bg-linear-to-br from-red-50 to-orange-50 border-b border-red-200">
                    <motion.div 
                      className="flex justify-center mb-6"
                      initial={{ scale: 0 }}
                      animate={{ scale: 1 }}
                      transition={{ delay: 0.3, type: "spring", stiffness: 300 }}
                    >
                      <div className="flex h-20 w-20 items-center justify-center rounded-2xl bg-red-100 text-red-600 shadow-lg">
                        <AlertTriangle className="h-10 w-10" />
                      </div>
                    </motion.div>
                    <motion.h1 
                      className="text-3xl font-bold text-red-700"
                      initial={{ y: 20, opacity: 0 }}
                      animate={{ y: 0, opacity: 1 }}
                      transition={{ delay: 0.4 }}
                    >
                      هذا الهاتف مُبلغ عن فقده أو سرقته
                    </motion.h1>
                    <motion.p 
                      className="mt-4 text-slate-600 font-medium"
                      initial={{ y: 20, opacity: 0 }}
                      animate={{ y: 0, opacity: 1 }}
                      transition={{ delay: 0.5 }}
                    >
                      إذا عثرت على هذا الهاتف، يرجى التواصل مع المالك الفوري
                    </motion.p>
                  </div>
                </motion.div>

                

                {/* Action Buttons */}
                <motion.div 
                  className="flex flex-col gap-4 sm:flex-row sm:justify-end mb-8"
                  initial={{ opacity: 0, y: 20 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: 0.8 }}
                >
                  <AnimatePresence>
                    {ownerNumber && (
                      <motion.div
                        initial={{ opacity: 0, scale: 0.9 }}
                        animate={{ opacity: 1, scale: 1 }}
                        exit={{ opacity: 0, scale: 0.9 }}
                        whileHover={{ scale: 1.05 }}
                        whileTap={{ scale: 0.95 }}
                      >
                        <div className="flex flex-col items-stretch gap-3">
                          <Button
                            type="button"
                            onClick={() => setShowOwnerContactOptions((isOpen) => !isOpen)}
                            className="bg-blue-600 hover:bg-blue-700 text-white rounded-2xl px-8 py-3 font-semibold shadow-md hover:shadow-lg transition-all flex items-center justify-center gap-2"
                          >
                            <Phone className="h-5 w-5" />
                            اتصل بالمالك
                          </Button>
                          <AnimatePresence>
                            {showOwnerContactOptions && (
                              <motion.div
                                initial={{ opacity: 0, height: 0, y: -8 }}
                                animate={{ opacity: 1, height: "auto", y: 0 }}
                                exit={{ opacity: 0, height: 0, y: -8 }}
                                className="flex flex-col gap-2 overflow-hidden sm:flex-row"
                              >
                                <Button
                                  asChild
                                  className="bg-blue-500 hover:bg-blue-600 text-white rounded-2xl px-6 py-3 font-semibold flex items-center justify-center gap-2"
                                >
                                  <a href={ownerPhoneHref}>
                                    <Phone className="h-5 w-5" />
                                    اتصال هاتفي
                                  </a>
                                </Button>
                                <Button
                                  asChild
                                  className="bg-green-600 hover:bg-green-700 text-white rounded-2xl px-6 py-3 font-semibold flex items-center justify-center gap-2"
                                >
                                  <a href={ownerWhatsappHref} target="_blank" rel="noreferrer noopener">
                                    <MessageCircle className="h-5 w-5" />
                                    واتساب
                                  </a>
                                </Button>
                              </motion.div>
                            )}
                          </AnimatePresence>
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>

                  <AnimatePresence>
                    {!ownerNumber && (
                      <motion.div
                        initial={{ opacity: 0, scale: 0.9 }}
                        animate={{ opacity: 1, scale: 1 }}
                        exit={{ opacity: 0, scale: 0.9 }}
                        whileHover={{ scale: 1.05 }}
                        whileTap={{ scale: 0.95 }}
                      >
                        <div className="flex w-full flex-col gap-3 sm:flex-row sm:items-center">
                          <input
                            type="tel"
                            value={finderPhone}
                            onChange={(event) => setFinderPhone(event.target.value)}
                            placeholder="اكتب رقم هاتفك"
                            aria-label="رقم هاتف الواجد"
                            disabled={contactStatus !== "idle"}
                            className="h-12 flex-1 rounded-2xl border border-slate-200 bg-white px-4 text-right text-slate-900 outline-none transition focus:border-amber-500 focus:ring-4 focus:ring-amber-500/10 disabled:opacity-70"
                            dir="ltr"
                          />
                          <div ref={captchaContainerRef} className="min-h-16.25" />
                          <Button
                            type="button"
                            onClick={handleContactOwner}
                            disabled={contactStatus !== "idle"}
                            className="bg-amber-500 hover:bg-amber-600 text-white rounded-2xl px-8 py-3 font-semibold shadow-md hover:shadow-lg transition-all flex items-center justify-center gap-2 disabled:opacity-70"
                          >
                            <BellRing className="h-5 w-5" />
                            {contactStatus === "sending"
                              ? "جارٍ إرسال الإشعار..."
                              : contactStatus === "sent"
                                ? "تم إشعار المالك"
                                : "تواصل مع المالك"}
                          </Button>
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </motion.div>

                {/* Privacy Notice */}
                <motion.div
                  initial={{ opacity: 0, y: 20 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: 0.9 }}
                  className="rounded-3xl border border-blue-200 bg-linear-to-br from-blue-50 to-slate-50 shadow-lg p-8 text-right"
                >
                  <div className="flex items-start gap-4">
                    <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-blue-100 text-blue-600 shrink-0">
                      <Lock className="h-6 w-6" />
                    </div>
                    <div>
                      <h3 className="text-lg font-semibold text-slate-900 mb-2">حماية الخصوصية</h3>
                      <p className="text-slate-600 leading-relaxed">
                        جميع البيانات المعروضة بهدف مساعدتك في إعادة الهاتف إلى مالكه. لن يتم مشاركة أي بيانات شخصية إضافية.
                      </p>
                    </div>
                  </div>
                </motion.div>
              </motion.div>
            )}
          </motion.div>

          {/* Footer */}
          <motion.footer 
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ delay: 1 }}
            className="mt-20 w-full border-t border-slate-200 bg-white/50 py-12 px-4"
          >
            <div className="text-center">
              <p className="text-sm text-slate-600">
                © {new Date().getFullYear()} IMEI SAFE. جميع الحقوق محفوظة.
              </p>
              <p className="mt-2 text-xs text-slate-500">
                منصة موثوقة لحماية هاتفك من السرقة والضياع
              </p>
            </div>
          </motion.footer>
        </div>
      </div>
    </div>
  );
}
