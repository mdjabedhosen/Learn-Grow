"use client";

import React, { useState } from "react";
import {
  Table,
  TableHeader,
  TableColumn,
  TableBody,
  TableRow,
  TableCell,
  Button,
  Chip,
  Modal,
  ModalContent,
  ModalHeader,
  ModalBody,
  ModalFooter,
  useDisclosure,
  Spinner,
  Select,
  SelectItem,
  Input,
  Card,
  CardBody,
  Skeleton,
  Tabs,
  Tab,
  Avatar,
} from "@nextui-org/react";
import { useRouter } from "next/navigation";
import { toast } from "react-toastify";
import {
  useGetAllOrdersQuery,
  useApproveOrderMutation,
  useRejectOrderMutation,
  useDeleteOrderMutation,
  useGetAbandonedCheckoutsQuery,
  useUpdateAbandonedCheckoutMutation,
} from "@/redux/api/orderApi";
import { FaArrowLeft, FaEye, FaShoppingCart, FaClock, FaCheckCircle, FaTimesCircle, FaSearch, FaSync, FaTrash, FaWhatsapp, FaDownload } from "react-icons/fa";
import { generateOrderReceiptPdf } from "@/utils/receiptPdf";

interface DeliveryAddress {
  name: string;
  phone: string;
  fullAddress: string;
  city: string;
  postalCode: string;
}

interface Order {
  _id: string;
  userId: {
    _id: string;
    name: string;
    email: string;
  };
  planType: "single" | "quarterly" | "kit" | "school" | "combo";
  courseId?: { _id: string; title: string };
  comboId?: { _id: string; name: string };
  includeKit?: boolean;
  kitOption?: "none" | "addon" | "bundle";
  kitPrice?: number;
  paymentMethodId: {
    _id: string;
    name: string;
    accountNumber: string;
    accountName?: string;
    bankName?: string;
    branchName?: string;
    routingNumber?: string;
    swiftCode?: string;
  };
  transactionId: string;
  senderNumber: string;
  /**
   * The bank account the customer paid FROM. A bank transfer comes from a
   * bank account, not a mobile wallet, so the student fills these in
   * instead of the sender number. The admin matches them against the bank
   * statement.
   */
  senderBankDetails?: {
    accountName: string;
    accountNumber: string;
    bankName: string;
    branchName: string;
  };
  /**
   * Cloudinary URL of the payment screenshot the student uploaded.
   * Present for bank transfers.
   */
  paymentScreenshot?: string;
  paymentStatus: "pending" | "approved" | "rejected";
  deliveryAddress?: DeliveryAddress;
  studentDetails?: {
    studentName?: string;
    studentAgeOrClass?: string;
    parentPhone?: string;
    parentEmail?: string;
  };
  startDate?: string;
  endDate?: string;
  isActive: boolean;
  price: number;
  createdAt: string;
}

const PLAN_LABELS = {
  single: "Single Course",
  quarterly: "Quarterly",
  kit: "Kit Only",
  school: "School Plan",
  combo: "Course Bundle",
};

const STATUS_COLOR_MAP: Record<string, "default" | "primary" | "success" | "warning" | "danger"> = {
  pending: "warning",
  approved: "success",
  rejected: "danger",
};

export default function OrdersAdminPage() {
  const router = useRouter();
  const { isOpen, onOpen, onOpenChange } = useDisclosure();

  // Language state & listener
  const [lang, setLang] = useState<"en" | "bn">("bn");
  React.useEffect(() => {
    const currentLang = (localStorage.getItem("preferredLanguage") as "en" | "bn") || "bn";
    setLang(currentLang);
    const handleLangChange = (e: any) => {
      setLang(e.detail?.language || (localStorage.getItem("preferredLanguage") as "en" | "bn") || "bn");
    };
    window.addEventListener("languageChange", handleLangChange);
    return () => window.removeEventListener("languageChange", handleLangChange);
  }, []);

  const [userRole, setUserRole] = React.useState<string>("");
  const [autoRefreshInterval, setAutoRefreshInterval] = React.useState<number>(0);

  React.useEffect(() => {
    const storedUser = localStorage.getItem("user");
    if (storedUser) {
      const user = JSON.parse(storedUser);
      setUserRole(user.role || "admin");
    }
  }, []);

  const [selectedOrder, setSelectedOrder] = useState<Order | null>(null);
  const [filterStatus, setFilterStatus] = useState<"all" | "pending" | "approved" | "rejected">("pending");
  const [searchTerm, setSearchTerm] = useState("");
  const [currentPage, setCurrentPage] = useState(1);
  const [isProcessing, setIsProcessing] = useState(false);
  const itemsPerPage = 10;

  const { data, isLoading, refetch } = useGetAllOrdersQuery({
    status: filterStatus === "all" ? undefined : filterStatus,
    page: currentPage,
    limit: itemsPerPage,
  });
  const [approveOrderMutation, { isLoading: approving }] = useApproveOrderMutation();
  const [rejectOrderMutation, { isLoading: rejecting }] = useRejectOrderMutation();
  const [deleteOrderMutation, { isLoading: deleting }] = useDeleteOrderMutation();
  const [activeView, setActiveView] = useState<"orders" | "abandoned">("orders");
  const { data: abandonedData, refetch: refetchAbandoned } = useGetAbandonedCheckoutsQuery({ status: "all", page: 1, limit: 50 });
  const [updateAbandonedMutation] = useUpdateAbandonedCheckoutMutation();
  const abandonedLeads = abandonedData?.data || [];

  React.useEffect(() => {
    if (autoRefreshInterval <= 0) return;
    const interval = setInterval(() => {
      refetch();
    }, autoRefreshInterval * 1000);
    return () => clearInterval(interval);
  }, [autoRefreshInterval, refetch]);

  const orders = data?.orders || [];
  const pagination = data?.pagination;

  const handleApprove = async () => {
    if (!selectedOrder) return;
    setIsProcessing(true);
    try {
      await approveOrderMutation(selectedOrder._id).unwrap();
      toast.success("Order approved & email sent!");
      refetch();
      onOpenChange();
    } catch (error: any) {
      toast.error(error?.data?.message || "Failed to approve order");
    } finally {
      setIsProcessing(false);
    }
  };

  const handleReject = async () => {
    if (!selectedOrder) return;
    setIsProcessing(true);
    try {
      await rejectOrderMutation({ id: selectedOrder._id }).unwrap();
      toast.success("Order rejected & notification sent!");
      refetch();
      onOpenChange();
    } catch (error: any) {
      toast.error(error?.data?.message || "Failed to reject order");
    } finally {
      setIsProcessing(false);
    }
  };

  const handleDelete = async () => {
    if (!selectedOrder) return;

    if (selectedOrder.paymentStatus === "approved") {
      toast.error("Approved orders cannot be deleted");
      return;
    }

    const ok = window.confirm("Are you sure you want to delete this order? This action cannot be undone.");
    if (!ok) return;

    setIsProcessing(true);
    try {
      await deleteOrderMutation(selectedOrder._id).unwrap();
      toast.success("Order deleted successfully");
      refetch();
      onOpenChange();
    } catch (error: any) {
      toast.error(error?.data?.message || "Failed to delete order");
    } finally {
      setIsProcessing(false);
    }
  };

  const openOrderDetails = (order: Order) => {
    setSelectedOrder(order);
    onOpen();
  };

  const filteredOrders = orders.filter((order) => {
    const searchLower = searchTerm.toLowerCase();
    return (
      (order.userId?.name?.toLowerCase().includes(searchLower) || false) ||
      (order.userId?.email?.toLowerCase().includes(searchLower) || false) ||
      (order.transactionId?.toLowerCase().includes(searchLower) || false)
    );
  });

  const totalPages = pagination?.totalPages || Math.max(1, Math.ceil(filteredOrders.length / itemsPerPage));
  const paginatedOrders = searchTerm ? filteredOrders : orders;

  React.useEffect(() => {
    if (currentPage > totalPages && totalPages > 0) {
      setCurrentPage(1);
    }
  }, [totalPages, currentPage]);

  const stats = {
    total: orders.length,
    pending: orders.filter((o) => o.paymentStatus === "pending").length,
    approved: orders.filter((o) => o.paymentStatus === "approved").length,
  };

  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <Spinner size="lg" label="Loading orders..." />
      </div>
    );
  }

  return (
    <div className="container mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 max-w-7xl">
      {/* Ambient Kodland Hero */}
      <div className="relative mb-8 overflow-hidden rounded-[28px] bg-gradient-to-r from-[#0F172A] via-[#1E293B] to-[#047857] p-6 sm:p-10 text-white shadow-2xl border border-white/10">
        <div className="absolute top-0 right-0 -mr-16 -mt-16 w-80 h-80 rounded-full bg-emerald-500/10 blur-3xl pointer-events-none" />
        <div className="relative z-10 flex flex-col md:flex-row md:items-center md:justify-between gap-6">
          <div className="space-y-3">
            <div className="flex items-center gap-3">
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-black bg-emerald-500/20 text-emerald-300 border border-emerald-400/30">
                <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                {lang === "bn" ? "অর্ডার ও পেমেন্ট সেন্টার" : "Transactions Hub"}
              </span>
              <span className="text-xs text-white/50 font-medium">
                {lang === "bn" ? "বিকাশ ও নগদ ভেরিফিকেশন" : "bKash & Nagad Verification"}
              </span>
            </div>
            <h1 className="text-2xl sm:text-4xl font-black tracking-tight text-white">
              {lang === "bn" ? "অর্ডার ও পেমেন্ট ব্যবস্থাপনা" : "Order & Payment Gateway"}
            </h1>
            <p className="text-sm sm:text-base text-emerald-100/80 max-w-2xl">
              {lang === "bn"
                ? "শিক্ষার্থীদের কোর্স ও রোবোটিক্স কিটের অর্ডার, ট্রানজেকশন আইডি এবং ডেলিভারি অ্যাড্রেস যাচাই করে অনুমোদন দিন।"
                : "Verify transaction IDs, approve course enrollments, and track hardware kit delivery addresses."}
            </p>
          </div>
          <div className="flex items-center gap-3">
            <Button
              variant="flat"
              onPress={() => router.push(userRole === "manager" ? "/manager" : "/admin")}
              className="bg-white/10 hover:bg-white/20 text-white font-bold rounded-xl border border-white/15 min-h-[44px]"
              startContent={<FaArrowLeft />}
            >
              {lang === "bn" ? "ড্যাশবোর্ডে ফিরুন" : "Back to Hub"}
            </Button>
          </div>
        </div>
      </div>

      {/* Stats Cards */}
      <div className="grid grid-cols-1 xs:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-5 mb-8">
        <Card className="rounded-[24px] border border-emerald-100 shadow-sm hover:shadow-md transition-all duration-300 bg-white">
          <CardBody className="p-5">
            <div className="flex items-center justify-between">
              <div className="flex-1 min-w-0">
                <p className="text-xs font-bold text-gray-500 uppercase tracking-wider mb-1">
                  {lang === "bn" ? "সর্বমোট অর্ডার" : "Total Orders"}
                </p>
                <p className="text-3xl font-black text-[#2C2C2C]">{stats.total}</p>
              </div>
              <div className="bg-emerald-50 text-emerald-600 p-3.5 rounded-2xl flex-shrink-0 ml-2">
                <FaShoppingCart className="text-2xl" />
              </div>
            </div>
          </CardBody>
        </Card>

        <Card className="rounded-[24px] border border-amber-100 shadow-sm hover:shadow-md transition-all duration-300 bg-white">
          <CardBody className="p-5">
            <div className="flex items-center justify-between">
              <div className="flex-1 min-w-0">
                <p className="text-xs font-bold text-amber-600 uppercase tracking-wider mb-1">
                  {lang === "bn" ? "অপেক্ষমাণ অর্ডার" : "Pending Approval"}
                </p>
                <p className="text-3xl font-black text-amber-600">{stats.pending}</p>
              </div>
              <div className="bg-amber-50 text-amber-600 p-3.5 rounded-2xl flex-shrink-0 ml-2 animate-pulse">
                <FaClock className="text-2xl" />
              </div>
            </div>
          </CardBody>
        </Card>

        <Card className="rounded-[24px] border border-blue-100 shadow-sm hover:shadow-md transition-all duration-300 bg-white xs:col-span-2 lg:col-span-1">
          <CardBody className="p-5">
            <div className="flex items-center justify-between">
              <div className="flex-1 min-w-0">
                <p className="text-xs font-bold text-blue-600 uppercase tracking-wider mb-1">
                  {lang === "bn" ? "অনুমোদিত ও সচল" : "Approved Orders"}
                </p>
                <p className="text-3xl font-black text-blue-600">{stats.approved}</p>
              </div>
              <div className="bg-blue-50 text-blue-600 p-3.5 rounded-2xl flex-shrink-0 ml-2">
                <FaCheckCircle className="text-2xl" />
              </div>
            </div>
          </CardBody>
        </Card>
      </div>

      {/* View Switcher: Paid Orders vs Abandoned Rescue Leads */}
      <div className="mb-5 flex flex-wrap gap-2">
        <Button
          color={activeView === "orders" ? "primary" : "default"}
          variant={activeView === "orders" ? "solid" : "flat"}
          onPress={() => setActiveView("orders")}
          className="font-bold rounded-xl"
        >
          Orders ({pagination?.total || orders.length})
        </Button>
        <Button
          color={activeView === "abandoned" ? "warning" : "default"}
          variant={activeView === "abandoned" ? "solid" : "flat"}
          onPress={() => {
            setActiveView("abandoned");
            refetchAbandoned();
          }}
          className="font-bold rounded-xl"
        >
          Abandoned Checkouts ({abandonedLeads.filter((l) => l.status === "abandoned").length} Pending Rescue)
        </Button>
      </div>

      {activeView === "abandoned" && (
        <Card className="mb-8 shadow-xl border border-amber-200">
          <CardBody className="p-4 sm:p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-3">
              <div>
                <h2 className="text-lg font-black text-slate-900">Abandoned Checkout Rescue Queue</h2>
                <p className="text-xs text-slate-500">
                  Parents who entered their phone number at checkout but did not finish payment. Contact within 2 hours.
                </p>
              </div>
              <Button size="sm" variant="flat" onPress={() => refetchAbandoned()} startContent={<FaSync />}>
                Refresh Leads
              </Button>
            </div>

            {abandonedLeads.length === 0 ? (
              <p className="text-sm text-slate-500 py-8 text-center">No abandoned checkouts recorded yet.</p>
            ) : (
              <div className="space-y-3">
                {abandonedLeads.map((lead) => {
                  const waDigits = (lead.phone || "").replace(/^\+/, "").replace(/\D/g, "");
                  const waPhone = waDigits.startsWith("0") ? `88${waDigits}` : waDigits;
                  const waHref = `https://wa.me/${waPhone}?text=${encodeURIComponent(
                    `আসসালামু আলাইকুম${lead.studentName ? ` ${lead.studentName}-এর অভিভাবক` : ""}, আপনি Learn & Grow-এর "${lead.courseTitle || lead.comboName || lead.planType}" (৳${(lead.amount || 0).toLocaleString()}) চেকআউটে ছিলেন। ভর্তি বা পেমেন্টে কোনো সাহায্য লাগবে কি?`
                  )}`;
                  return (
                    <div key={lead._id} className="p-4 rounded-xl border border-slate-200 bg-slate-50/70 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="space-y-1 text-sm">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-black text-slate-900">{lead.studentName || lead.name || "Parent Lead"}</span>
                          {lead.studentAgeOrClass && <Chip size="sm" variant="flat">{lead.studentAgeOrClass}</Chip>}
                          <Chip
                            size="sm"
                            color={lead.status === "converted" ? "success" : lead.status === "contacted" ? "primary" : lead.status === "dismissed" ? "default" : "warning"}
                            variant="flat"
                          >
                            {lead.status}
                          </Chip>
                        </div>
                        <p className="text-xs text-slate-600">
                          <strong>Phone:</strong> {lead.phone} {lead.email ? `• ${lead.email}` : ""} • <strong>Item:</strong> {lead.courseTitle || lead.comboName || lead.planType} (৳{(lead.amount || 0).toLocaleString()})
                        </p>
                        <p className="text-[11px] text-slate-400">
                          Captured: {new Date(lead.updatedAt || lead.createdAt).toLocaleString()}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <a
                          href={waHref}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-bold hover:bg-emerald-700"
                        >
                          <FaWhatsapp />
                          <span>WhatsApp Rescue</span>
                        </a>
                        {lead.status !== "contacted" && (
                          <Button
                            size="sm"
                            color="primary"
                            variant="flat"
                            onPress={() => updateAbandonedMutation({ id: lead._id, status: "contacted" })}
                          >
                            Mark Contacted
                          </Button>
                        )}
                        {lead.status !== "dismissed" && (
                          <Button
                            size="sm"
                            variant="light"
                            onPress={() => updateAbandonedMutation({ id: lead._id, status: "dismissed" })}
                          >
                            Dismiss
                          </Button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </CardBody>
        </Card>
      )}

      {/* Filters - Modern Design */}
      <div className="mb-5 sm:mb-6 bg-gradient-to-br from-white to-gray-50 rounded-2xl shadow-xl border-2 border-gray-100 p-4 sm:p-6 backdrop-blur-sm">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4 items-end">
          <div className="space-y-2">
            <label className="text-xs font-semibold text-gray-600 uppercase tracking-wide">Search</label>
            <Input
              placeholder="Name, email or transaction ID..."
              value={searchTerm}
              onValueChange={setSearchTerm}
              startContent={<FaSearch className="text-emerald-500" />}
              size="lg"
              variant="bordered"
              classNames={{
                input: "text-sm sm:text-base",
                inputWrapper: "min-h-[48px] border-2 border-gray-200 hover:border-emerald-400 focus-within:border-emerald-500 transition-all duration-300 bg-white shadow-sm hover:shadow-md",
              }}
            />
          </div>
          <div className="space-y-2">
            <label className="text-xs font-semibold text-gray-600 uppercase tracking-wide">Status</label>
            <Select
              placeholder="Select status"
              selectedKeys={[filterStatus]}
              onSelectionChange={(keys) => {
                setFilterStatus((Array.from(keys)[0] as string) as any);
              }}
              size="lg"
              variant="bordered"
              classNames={{
                trigger: "min-h-[48px] border-2 border-gray-200 hover:border-emerald-400 focus:border-emerald-500 transition-all duration-300 bg-white shadow-sm hover:shadow-md",
              }}
            >
              <SelectItem key="all">All Orders</SelectItem>
              <SelectItem key="pending">Pending</SelectItem>
              <SelectItem key="approved">Approved</SelectItem>
              <SelectItem key="rejected">Rejected</SelectItem>
            </Select>
          </div>
          <div className="space-y-2">
            <label className="text-xs font-semibold text-gray-600 uppercase tracking-wide">Auto Refresh</label>
            <Select
              placeholder="Select interval"
              selectedKeys={[String(autoRefreshInterval)]}
              onSelectionChange={(keys) => {
                setAutoRefreshInterval(Number(Array.from(keys)[0]));
              }}
              size="lg"
              variant="bordered"
              classNames={{
                trigger: "min-h-[48px] border-2 border-gray-200 hover:border-emerald-400 focus:border-emerald-500 transition-all duration-300 bg-white shadow-sm hover:shadow-md",
              }}
            >
              <SelectItem key="0">Disabled</SelectItem>
              <SelectItem key="5">5 seconds</SelectItem>
              <SelectItem key="10">10 seconds</SelectItem>
              <SelectItem key="30">30 seconds</SelectItem>
              <SelectItem key="60">1 minute</SelectItem>
            </Select>
          </div>
          <Button
            color="primary"
            onPress={() => refetch()}
            isLoading={isLoading}
            size="lg"
            startContent={<FaSync />}
            className="min-h-[48px] font-bold bg-gradient-to-r from-emerald-500 to-teal-600 hover:from-emerald-600 hover:to-teal-700 shadow-lg hover:shadow-xl transition-all duration-300 transform hover:scale-105"
          >
            Refresh
          </Button>
        </div>
      </div>

      {/* Orders Table/Cards */}
      <Card className="shadow-xl">
        <CardBody className="p-0 sm:p-4 lg:p-6">
          {isLoading ? (
            <div className="space-y-3 sm:space-y-4 p-4">
              {[...Array(10)].map((_, i) => (
                <Skeleton key={i} className="h-20 sm:h-24 w-full rounded-lg" />
              ))}
            </div>
          ) : paginatedOrders.length === 0 ? (
            <div className="text-center py-10 sm:py-12 lg:py-16 px-4">
              <div className="bg-gradient-to-br from-emerald-100 to-teal-200 w-24 h-24 sm:w-28 sm:h-28 rounded-full flex items-center justify-center mx-auto mb-6">
                <FaShoppingCart className="text-4xl sm:text-5xl text-emerald-600" />
              </div>
              <h3 className="text-lg sm:text-xl lg:text-2xl font-bold text-gray-800 mb-2 sm:mb-3">
                No orders found
              </h3>
              <p className="text-sm sm:text-base text-gray-500 max-w-md mx-auto">
                {searchTerm || filterStatus !== "all"
                  ? "Try adjusting your search or filter criteria"
                  : "No orders available yet"}
              </p>
            </div>
          ) : (
            <>
              {/* Desktop Table View */}
              <div className="hidden lg:block overflow-x-auto">
                <Table aria-label="Orders table" classNames={{ wrapper: "shadow-none" }} removeWrapper>
                  <TableHeader>
                    <TableColumn>USER</TableColumn>
                    <TableColumn>PLAN</TableColumn>
                    <TableColumn>COURSE/BUNDLE</TableColumn>
                    <TableColumn>PRICE</TableColumn>
                    <TableColumn>ACCESS TIME</TableColumn>
                    <TableColumn>STATUS</TableColumn>
                    <TableColumn>ORDER DATE</TableColumn>
                    <TableColumn>ACTIONS</TableColumn>
                  </TableHeader>
                  <TableBody>
                    {paginatedOrders.map((order) => (
                      <TableRow key={order._id} className="hover:bg-gray-50">
                        <TableCell>
                          <div className="flex items-center gap-3">
                            <Avatar
                              name={order.userId?.name}
                              size="sm"
                              fallback={
                                <div className="bg-gradient-to-br from-emerald-500 to-teal-600 w-full h-full flex items-center justify-center text-white text-sm font-bold">
                                  {order.userId?.name?.charAt(0).toUpperCase()}
                                </div>
                              }
                            />
                            <div className="min-w-0">
                              <p className="font-semibold text-gray-900 truncate">{order.userId?.name || "Unknown User"}</p>
                              <p className="text-xs text-gray-500 truncate">{order.userId?.email || "N/A"}</p>
                            </div>
                          </div>
                        </TableCell>
                        <TableCell>
                          <div className="flex flex-col gap-1 items-start">
                            <Chip size="sm" variant="flat" color="primary">
                              {PLAN_LABELS[order.planType]}
                            </Chip>
                            {order.planType === "single" && order.includeKit ? (
                              <Chip size="sm" variant="flat" color="secondary" className="text-[11px] font-bold">
                                {order.kitOption === "bundle"
                                  ? `Course + Kit Bundle (+৳${(order.kitPrice || 0).toLocaleString()})`
                                  : `+ Robotics Kit (৳${(order.kitPrice || 0).toLocaleString()})`}
                              </Chip>
                            ) : order.planType === "single" ? (
                              <span className="text-[11px] text-gray-500 font-medium">Course Only</span>
                            ) : null}
                          </div>
                        </TableCell>
                        <TableCell>
                          {order.courseId ? (
                            <div className="min-w-0">
                              <p className="font-semibold text-sm text-gray-800 truncate">{order.courseId.title}</p>
                              <p className="text-xs text-gray-500">ID: {order.courseId._id.slice(-6)}</p>
                            </div>
                          ) : order.comboId ? (
                            <div className="min-w-0">
                              <p className="font-semibold text-sm text-gray-800 truncate">{order.comboId.name}</p>
                              <p className="text-xs text-gray-500">Bundle</p>
                            </div>
                          ) : order.planType === "kit" ? (
                            <p className="text-sm text-gray-600">Delivery Required</p>
                          ) : (
                            <p className="text-sm text-gray-500">All Courses Access</p>
                          )}
                        </TableCell>
                        <TableCell>
                          <span className="font-bold text-primary">৳{(order.price || 0).toLocaleString()}</span>
                        </TableCell>
                        <TableCell>
                          {order.startDate && order.endDate ? (
                            <div className="space-y-1.5">
                              <div className="flex items-center gap-2 text-xs">
                                <span className="font-semibold text-emerald-700">{new Date(order.startDate).toLocaleDateString()}</span>
                                <span className="text-gray-400">→</span>
                                <span className="font-semibold text-rose-700">{new Date(order.endDate).toLocaleDateString()}</span>
                              </div>
                              {order.isActive && new Date(order.endDate) > new Date() && (
                                <Chip size="sm" color="success" variant="flat" className="text-xs">Active</Chip>
                              )}
                            </div>
                          ) : (
                            <p className="text-sm text-gray-400 italic">Pending</p>
                          )}
                        </TableCell>
                        <TableCell>
                          <Chip
                            color={STATUS_COLOR_MAP[order.paymentStatus]}
                            variant="solid"
                            size="sm"
                            className="font-semibold"
                          >
                            {order.paymentStatus === "pending" && "Pending"}
                            {order.paymentStatus === "approved" && "Approved"}
                            {order.paymentStatus === "rejected" && "Rejected"}
                          </Chip>
                        </TableCell>
                        <TableCell>
                          <div className="text-sm">
                            <p className="font-semibold text-gray-800">{new Date(order.createdAt).toLocaleDateString()}</p>
                            <p className="text-xs text-gray-500">{new Date(order.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</p>
                          </div>
                        </TableCell>
                        <TableCell>
                          <Button
                            color="primary"
                            variant="flat"
                            size="sm"
                            startContent={<FaEye />}
                            onPress={() => openOrderDetails(order)}
                          >
                            Details
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>

              {/* Mobile/Tablet Card View */}
              <div className="lg:hidden space-y-3 sm:space-y-4 p-4">
                {paginatedOrders.map((order) => (
                  <Card
                    key={order._id}
                    className="border border-gray-200 hover:border-primary-300 transition-colors shadow-sm hover:shadow-md"
                  >
                    <CardBody className="p-4 sm:p-5">
                      <div className="flex items-start gap-3 sm:gap-4 mb-3 sm:mb-4">
                        <Avatar
                          name={order.userId?.name}
                          size="lg"
                          fallback={
                            <div className="bg-gradient-to-br from-emerald-500 to-teal-600 w-full h-full flex items-center justify-center text-white text-xl font-bold">
                              {order.userId?.name?.charAt(0).toUpperCase()}
                            </div>
                          }
                          className="flex-shrink-0"
                        />
                        <div className="flex-1 min-w-0">
                          <h3 className="font-semibold text-base sm:text-lg text-gray-900 mb-1 truncate">
                            {order.userId?.name || "Unknown User"}
                          </h3>
                          <p className="text-xs text-gray-500 truncate mb-2">{order.userId?.email || "N/A"}</p>
                          <div className="flex items-center gap-2 flex-wrap">
                            <Chip size="sm" variant="flat" color="primary">
                              {PLAN_LABELS[order.planType]}
                            </Chip>
                            {order.planType === "single" && order.includeKit && (
                              <Chip size="sm" variant="flat" color="secondary" className="font-bold">
                                {order.kitOption === "bundle" ? "Course + Kit Bundle" : `+ Robotics Kit (৳${(order.kitPrice || 0).toLocaleString()})`}
                              </Chip>
                            )}
                            <Chip
                              color={STATUS_COLOR_MAP[order.paymentStatus]}
                              variant="solid"
                              size="sm"
                            >
                              {order.paymentStatus === "pending" && "Pending"}
                              {order.paymentStatus === "approved" && "Approved"}
                              {order.paymentStatus === "rejected" && "Rejected"}
                            </Chip>
                          </div>
                        </div>
                      </div>

                      <div className="space-y-2 mb-4 bg-gradient-to-br from-gray-50 to-gray-100 rounded-xl p-3 border border-gray-200">
                        <div className="text-sm">
                          <span className="text-gray-500 font-medium">Price:</span>
                          <span className="font-bold text-emerald-600 ml-2">৳{(order.price || 0).toLocaleString()}</span>
                        </div>
                        <div className="text-sm">
                          <span className="text-gray-500 font-medium">Order Date:</span>
                          <span className="text-gray-700 ml-2">{new Date(order.createdAt).toLocaleDateString()}</span>
                        </div>
                        {order.courseId && (
                          <div className="text-sm">
                            <span className="text-gray-500 font-medium">Course:</span>
                            <span className="text-gray-700 ml-2 truncate block">{order.courseId.title}</span>
                          </div>
                        )}
                        {order.comboId && (
                          <div className="text-sm">
                            <span className="text-gray-500 font-medium">Bundle:</span>
                            <span className="text-gray-700 ml-2 truncate block">{order.comboId.name}</span>
                          </div>
                        )}
                        {order.startDate && order.endDate && (
                          <div className="text-sm">
                            <span className="text-gray-500 font-medium">Access:</span>
                            <div className="flex items-center gap-2 mt-1">
                              <span className="font-semibold text-emerald-700 text-xs">{new Date(order.startDate).toLocaleDateString()}</span>
                              <span className="text-gray-400">→</span>
                              <span className="font-semibold text-rose-700 text-xs">{new Date(order.endDate).toLocaleDateString()}</span>
                              {order.isActive && new Date(order.endDate) > new Date() && (
                                <Chip size="sm" color="success" variant="flat" className="text-xs ml-1">Active</Chip>
                              )}
                            </div>
                          </div>
                        )}
                      </div>

                      <Button
                        size="md"
                        color="primary"
                        variant="flat"
                        className="w-full min-h-[44px] font-semibold"
                        startContent={<FaEye />}
                        onPress={() => openOrderDetails(order)}
                      >
                        View Details
                      </Button>
                    </CardBody>
                  </Card>
                ))}
              </div>

              {/* Pagination */}
              {totalPages > 1 && (
                <Card className="mt-6 shadow-lg border border-gray-200">
                  <CardBody className="p-4 sm:p-6">
                    <div className="flex flex-col items-center gap-4">
                      <div className="flex items-center gap-2 flex-wrap justify-center">
                        <Button
                          size="md"
                          isDisabled={currentPage === 1}
                          variant="flat"
                          className="text-sm sm:text-base font-semibold px-4 min-h-[44px]"
                          onPress={() => setCurrentPage(Math.max(1, currentPage - 1))}
                        >
                          ← Previous
                        </Button>

                        <div className="hidden sm:flex gap-1.5">
                          {Array.from({ length: Math.min(totalPages, 7) }, (_, i) => {
                            const startPage = Math.max(1, currentPage - 2);
                            return startPage + i;
                          }).map((page) => (
                            <Button
                              key={page}
                              size="md"
                              color={currentPage === page ? "primary" : "default"}
                              variant={currentPage === page ? "solid" : "flat"}
                              className={`text-sm font-semibold px-3 min-w-[44px] min-h-[44px] ${currentPage === page ? "shadow-lg" : ""
                                }`}
                              onPress={() => setCurrentPage(page)}
                            >
                              {page}
                            </Button>
                          ))}
                        </div>

                        <Button
                          size="md"
                          isDisabled={currentPage === totalPages}
                          variant="flat"
                          className="text-sm sm:text-base font-semibold px-4 min-h-[44px]"
                          onPress={() => setCurrentPage(Math.min(totalPages, currentPage + 1))}
                        >
                          Next →
                        </Button>
                      </div>

                      <div className="text-xs sm:text-sm text-gray-600 font-medium text-center bg-gray-50 px-4 py-2 rounded-full">
                        Page <span className="font-bold text-primary-600">{currentPage}</span> of <span className="font-bold">{totalPages}</span> • Total: <span className="font-bold text-primary-600">{pagination?.total || filteredOrders.length}</span> orders
                      </div>
                    </div>
                  </CardBody>
                </Card>
              )}
            </>
          )}
        </CardBody>
      </Card>

      {/* Order Details Modal */}
      <Modal
        size="2xl"
        isOpen={isOpen}
        onOpenChange={onOpenChange}
        scrollBehavior="inside"
      >
        <ModalContent>
          {(onClose) => (
            <>
              {isProcessing && (
                <div className="absolute inset-0 bg-white/90 backdrop-blur-sm z-50 flex items-center justify-center rounded-xl">
                  <div className="flex flex-col items-center gap-4 p-6">
                    <Spinner size="lg" color="primary" />
                    <div className="text-center">
                      <p className="text-lg font-bold text-gray-800 animate-pulse mb-1">
                        Processing...
                      </p>
                      <p className="text-sm text-gray-600">
                        Please wait
                      </p>
                    </div>
                  </div>
                </div>
              )}

              <ModalHeader className="bg-gradient-to-r from-emerald-600 to-teal-600 text-white rounded-t-lg">
                <div className="flex items-center gap-3">
                  <div className="bg-white/20 p-2 rounded-lg">
                    <FaShoppingCart className="text-xl" />
                  </div>
                  <div>
                    <h2 className="text-xl font-bold">Order Details</h2>
                    <p className="text-sm text-white/90 font-normal">Review and manage order</p>
                  </div>
                </div>
              </ModalHeader>
              <ModalBody className="p-6 space-y-4">
                {selectedOrder && (
                  <div className="space-y-4">
                    {/* User & Student Info */}
                    <div className="bg-gray-50 p-4 rounded-lg">
                      <h3 className="font-semibold mb-3 text-sm flex items-center gap-2">
                        Student & Parent Information
                      </h3>
                      <div className="space-y-2 text-sm">
                        <p><span className="text-gray-600">Account / Name:</span> <span className="font-medium">{selectedOrder.studentDetails?.studentName || selectedOrder.userId?.name || "Unknown User"}</span></p>
                        {selectedOrder.studentDetails?.studentAgeOrClass && (
                          <p><span className="text-gray-600">Age / Class:</span> <span className="font-medium">{selectedOrder.studentDetails.studentAgeOrClass}</span></p>
                        )}
                        <p><span className="text-gray-600">Parent Mobile:</span> <span className="font-medium">{selectedOrder.studentDetails?.parentPhone || selectedOrder.deliveryAddress?.phone || selectedOrder.senderNumber || "N/A"}</span></p>
                        <p><span className="text-gray-600">Email:</span> <span className="font-medium">{selectedOrder.studentDetails?.parentEmail || selectedOrder.userId?.email || "N/A"}</span></p>
                      </div>
                    </div>

                    {/* Order Info */}
                    <div className="bg-gradient-to-br from-blue-50 to-purple-50 p-4 rounded-lg border border-blue-200">
                      <h3 className="font-semibold mb-3 text-sm flex items-center gap-2">
                        Order Information
                      </h3>
                      <div className="space-y-2 text-sm">
                        <div><span className="text-gray-600">Order ID:</span> <code className="ml-1 bg-white px-2 py-1 rounded text-xs">{selectedOrder._id.slice(-8)}</code></div>
                        <div className="flex items-center gap-1 flex-wrap">
                          <span className="text-gray-600">Plan:</span>
                          <Chip size="sm" color="primary" variant="flat" className="ml-1">{PLAN_LABELS[selectedOrder.planType]}</Chip>
                          {selectedOrder.planType === "single" && (
                            <Chip
                              size="sm"
                              color={selectedOrder.includeKit ? "secondary" : "default"}
                              variant="flat"
                              className="ml-1 font-semibold"
                            >
                              {selectedOrder.includeKit
                                ? selectedOrder.kitOption === "bundle"
                                  ? `Course + Kit Bundle (+৳${(selectedOrder.kitPrice || 0).toLocaleString()})`
                                  : `Course + Robotics Kit (+৳${(selectedOrder.kitPrice || 0).toLocaleString()})`
                                : "Course Only"}
                            </Chip>
                          )}
                        </div>
                        <div><span className="text-gray-600">Price:</span> <span className="ml-1 font-bold text-primary">৳{(selectedOrder.price || 0).toLocaleString()}</span></div>
                        <div><span className="text-gray-600">Date:</span> <span className="ml-1">{new Date(selectedOrder.createdAt).toLocaleDateString()}</span> <span className="text-xs text-gray-500">({new Date(selectedOrder.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })})</span></div>
                      </div>
                    </div>

                    {/* Course/Bundle Info */}
                    {selectedOrder.courseId && (
                      <div className="bg-gradient-to-br from-green-50 to-teal-50 p-4 rounded-lg border border-green-200">
                        <h3 className="font-semibold mb-3 text-sm flex items-center gap-2">
                          Course
                        </h3>
                        <div className="space-y-2 text-sm">
                          <p><span className="text-gray-600">Title:</span> <span className="ml-1 font-semibold text-green-900">{selectedOrder.courseId.title}</span></p>
                          <p><span className="text-gray-600">ID:</span> <code className="ml-1 bg-white px-2 py-1 rounded text-xs">{selectedOrder.courseId._id.slice(-6)}</code></p>
                        </div>
                      </div>
                    )}
                    {selectedOrder.comboId && (
                      <div className="bg-gradient-to-br from-purple-50 to-pink-50 p-4 rounded-lg border border-purple-200">
                        <h3 className="font-semibold mb-3 text-sm flex items-center gap-2">
                          Bundle
                        </h3>
                        <div className="space-y-2 text-sm">
                          <p><span className="text-gray-600">Name:</span> <span className="ml-1 font-semibold text-purple-900">{selectedOrder.comboId.name}</span></p>
                          <p><span className="text-gray-600">ID:</span> <code className="ml-1 bg-white px-2 py-1 rounded text-xs">{selectedOrder.comboId._id.slice(-6)}</code></p>
                        </div>
                      </div>
                    )}

                    {/* Payment Info */}
                    <div className="bg-gray-50 p-4 rounded-lg">
                      <h3 className="font-semibold mb-3 text-sm">Payment Information</h3>
                      <div className="space-y-2 text-sm">
                        <p><span className="text-gray-600">Method:</span> <span className="font-medium">{selectedOrder.paymentMethodId.name}</span></p>
                        <p><span className="text-gray-600">Account:</span> <span className="font-medium">{selectedOrder.paymentMethodId.accountNumber}</span></p>
                        {selectedOrder.paymentMethodId.accountName && (
                          <p><span className="text-gray-600">Account Name:</span> <span className="font-medium">{selectedOrder.paymentMethodId.accountName}</span></p>
                        )}
                        {selectedOrder.paymentMethodId.bankName && (
                          <p><span className="text-gray-600">Bank:</span> <span className="font-medium">{selectedOrder.paymentMethodId.bankName}</span></p>
                        )}
                        {selectedOrder.paymentMethodId.branchName && (
                          <p><span className="text-gray-600">Branch:</span> <span className="font-medium">{selectedOrder.paymentMethodId.branchName}</span></p>
                        )}
                        {selectedOrder.paymentMethodId.routingNumber && (
                          <p><span className="text-gray-600">Routing:</span> <span className="font-medium">{selectedOrder.paymentMethodId.routingNumber}</span></p>
                        )}
                        <p><span className="text-gray-600">Transaction:</span> <span className="font-medium">{selectedOrder.transactionId}</span></p>
                        <p><span className="text-gray-600">Sender:</span> <span className="font-medium">{selectedOrder.senderNumber}</span></p>
                      </div>
                    </div>

                    {/* The account the student paid FROM. The admin matches
                        this against the bank statement, so it is shown next
                        to the screenshot. */}
                    {selectedOrder.senderBankDetails && (
                      <div className="bg-emerald-50 p-4 rounded-lg border border-emerald-200">
                        <h3 className="font-semibold mb-3 text-sm">
                          Paid From (Student Bank Account)
                        </h3>
                        <div className="space-y-2 text-sm bg-white p-3 rounded">
                          <p><span className="text-gray-600">Account Name:</span> <span className="ml-1 font-medium">{selectedOrder.senderBankDetails.accountName || "-"}</span></p>
                          <p><span className="text-gray-600">Account Number:</span> <span className="ml-1 font-medium font-mono">{selectedOrder.senderBankDetails.accountNumber || "-"}</span></p>
                          <p><span className="text-gray-600">Bank:</span> <span className="ml-1 font-medium">{selectedOrder.senderBankDetails.bankName || "-"}</span></p>
                          <p><span className="text-gray-600">Branch:</span> <span className="ml-1 font-medium">{selectedOrder.senderBankDetails.branchName || "-"}</span></p>
                        </div>
                      </div>
                    )}

                    {/* Payment screenshot - the evidence the admin needs to
                        verify a bank transfer. Click to open it full size. */}
                    {selectedOrder.paymentScreenshot && (
                      <div className="bg-gray-50 p-4 rounded-lg">
                        <h3 className="font-semibold mb-3 text-sm">
                          Payment Screenshot
                        </h3>
                        <a
                          href={selectedOrder.paymentScreenshot}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="block"
                        >
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img
                            src={selectedOrder.paymentScreenshot}
                            alt="Payment screenshot"
                            className="max-h-96 w-auto rounded-lg border border-gray-200 object-contain bg-white hover:opacity-90 transition-opacity"
                          />
                        </a>
                        <p className="text-xs text-gray-500 mt-2">
                          Click the image to open the full-size screenshot.
                        </p>
                      </div>
                    )}

                    {/* Delivery Address - Show for Kit, Quarterly, Combo, and Course + Kit Add-on */}
                    {selectedOrder.deliveryAddress && (selectedOrder.includeKit || selectedOrder.planType === "kit" || selectedOrder.planType === "quarterly" || selectedOrder.planType === "combo") && (
                      <div className="bg-gradient-to-br from-amber-50 to-orange-50 p-4 rounded-lg border border-amber-200">
                        <h3 className="font-semibold mb-3 text-sm flex items-center gap-2">
                          Delivery Address
                        </h3>
                        <div className="space-y-2 text-sm bg-white p-3 rounded">
                          <p><span className="text-gray-600">Name:</span> <span className="ml-1 font-medium">{selectedOrder.deliveryAddress.name}</span></p>
                          <p><span className="text-gray-600">Phone:</span> <span className="ml-1 font-medium">{selectedOrder.deliveryAddress.phone}</span></p>
                          <p><span className="text-gray-600">Address:</span> <span className="ml-1 font-medium block mt-1">{selectedOrder.deliveryAddress.fullAddress}</span></p>
                          <p><span className="text-gray-600">City:</span> <span className="ml-1 font-medium">{selectedOrder.deliveryAddress.city}</span></p>
                          <p><span className="text-gray-600">Postal Code:</span> <span className="ml-1 font-medium">{selectedOrder.deliveryAddress.postalCode}</span></p>
                        </div>
                      </div>
                    )}

                    {/* Status */}
                    <div className="bg-gradient-to-br from-purple-50 to-pink-50 p-4 rounded-lg border border-purple-200">
                      <h3 className="font-semibold mb-3 text-sm flex items-center gap-2">
                        <FaClock className="text-purple-600 w-3.5 h-3.5" />
                        <span>Payment Status</span>
                      </h3>
                      <div className="flex items-center gap-2 mb-3">
                        <span className="text-gray-600 font-medium text-sm">Payment:</span>
                        <Chip
                          color={STATUS_COLOR_MAP[selectedOrder.paymentStatus]}
                          variant="solid"
                          size="sm"
                        >
                          {selectedOrder.paymentStatus === "pending" && "Pending"}
                          {selectedOrder.paymentStatus === "approved" && "Approved"}
                          {selectedOrder.paymentStatus === "rejected" && "Rejected"}
                        </Chip>
                      </div>
                      {selectedOrder.startDate && selectedOrder.endDate && (
                        <div className="bg-white p-3 rounded space-y-2 text-sm">
                          <div className="flex justify-between items-center">
                            <div>
                              <p className="text-xs text-gray-500">Start</p>
                              <p className="font-semibold text-green-700">{new Date(selectedOrder.startDate).toLocaleDateString()}</p>
                            </div>
                            <div>→</div>
                            <div>
                              <p className="text-xs text-gray-500">End</p>
                              <p className="font-semibold text-red-700">{new Date(selectedOrder.endDate).toLocaleDateString()}</p>
                            </div>
                          </div>
                          {selectedOrder.isActive && new Date(selectedOrder.endDate) > new Date() && (
                            <Chip size="sm" color="success" variant="flat">Active</Chip>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </ModalBody>
              <ModalFooter className="gap-3 bg-gray-50 border-t border-gray-200 p-6">
                {selectedOrder?.paymentStatus === "pending" && (
                  <>
                    <Button
                      color="success"
                      onPress={handleApprove}
                      isLoading={approving || isProcessing}
                      isDisabled={rejecting || isProcessing}
                      startContent={<FaCheckCircle />}
                      size="lg"
                      className="flex-1 min-h-[44px] font-semibold shadow-lg"
                    >
                      Approve Order
                    </Button>
                    <Button
                      color="danger"
                      variant="flat"
                      onPress={handleReject}
                      isLoading={rejecting || isProcessing}
                      isDisabled={approving || isProcessing}
                      startContent={<FaTimesCircle />}
                      size="lg"
                      className="flex-1 min-h-[44px] font-semibold"
                    >
                      Reject Order
                    </Button>
                  </>
                )}
                {selectedOrder && selectedOrder.paymentStatus !== "approved" && (
                  <Button
                    color="danger"
                    variant="flat"
                    onPress={handleDelete}
                    isLoading={deleting || isProcessing}
                    isDisabled={approving || rejecting || isProcessing}
                    startContent={<FaTrash />}
                    size="lg"
                    className="min-h-[44px] font-semibold"
                  >
                    Delete Order
                  </Button>
                )}
                <Button
                  color="primary"
                  variant="flat"
                  onPress={() => {
                    if (!selectedOrder) return;
                    generateOrderReceiptPdf({
                      orderId: selectedOrder._id,
                      studentName: selectedOrder.studentDetails?.studentName || selectedOrder.userId?.name || "Student",
                      studentAgeOrClass: selectedOrder.studentDetails?.studentAgeOrClass,
                      parentPhone: selectedOrder.studentDetails?.parentPhone || selectedOrder.deliveryAddress?.phone || selectedOrder.senderNumber,
                      itemTitle: selectedOrder.courseId?.title || selectedOrder.comboId?.name || PLAN_LABELS[selectedOrder.planType],
                      amount: selectedOrder.price || 0,
                      date: new Date(selectedOrder.createdAt).toLocaleDateString("en-GB"),
                      seatNumber: selectedOrder.paymentStatus === "approved" ? "Confirmed Seat (10 Jan 2027 Cohort)" : "Pending Verification",
                      transactionId: selectedOrder.transactionId,
                      paymentMethod: selectedOrder.paymentMethodId?.name,
                      paymentStatus: selectedOrder.paymentStatus,
                      includeKit: Boolean(selectedOrder.includeKit || selectedOrder.planType === "kit" || selectedOrder.planType === "combo"),
                    });
                  }}
                  startContent={<FaDownload />}
                  size="lg"
                  className="min-h-[44px] font-semibold"
                >
                  Receipt PDF
                </Button>
                <Button
                  variant="light"
                  onPress={onClose}
                  size="lg"
                  className="min-h-[44px] font-semibold"
                  isDisabled={isProcessing}
                >
                  Close
                </Button>
              </ModalFooter>
            </>
          )}
        </ModalContent>
      </Modal>
    </div>
  );
}
