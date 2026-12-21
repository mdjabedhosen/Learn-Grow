"use client";

import React, { useState, useEffect, Suspense, useMemo } from "react";
import dynamic from "next/dynamic";
import "react-quill-new/dist/quill.snow.css";

import {
  Card,
  CardBody,
  Input,
  Button,
  Select,
  SelectItem,
  Switch,
  Spinner,
  Modal,
  ModalContent,
  ModalHeader,
  ModalBody,
  ModalFooter,
  useDisclosure,
  Divider,
  Avatar,
} from "@nextui-org/react";
import { useRouter, useSearchParams } from "next/navigation";
const ReactQuill = dynamic(() => import("react-quill-new"), { ssr: false });
import {
  useGetCourseByIdQuery,
  useUpdateCourseMutation,
} from "@/redux/api/courseApi";
import { useGetAllCategoriesQuery, useCreateCategoryMutation } from "@/redux/api/categoryApi";
import {
  useGetApprovedInstructorsPublicQuery,
  useGetAllInstructorsQuery,
  useGetUsersAdminQuery,
} from "@/redux/api/userApi";
import {
  FaPlus,
  FaArrowLeft,
  FaBook,
  FaMoneyBillWave,
  FaGraduationCap,
  FaImage,
  FaVideo,
  FaSave,
  FaTimes,
  FaTags,
  FaInfoCircle,
  FaCalendarAlt,
  FaClock,
  FaCloudUploadAlt,
  FaTrash,
  FaUsers,
  FaUserTie,
} from "react-icons/fa";
import { toast } from "react-toastify";
import { resolveImageSrc } from "@/utils/image";
import { getCoursePricing, validateDiscountPrice } from "@/utils/pricing";

const ACCESS_DURATIONS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "11", "12", "lifetime"];
const API_BASE_URL = (process.env.NEXT_PUBLIC_API_URL || "http://localhost:5000/api").replace(/\/+$/, "");

function EditCourseContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const courseId = searchParams.get("id");

  const { data: courseData, isLoading: isFetching } = useGetCourseByIdQuery(
    courseId ?? "",
    {
      skip: !courseId,
    }
  );

  const course = courseData?.data || courseData;
  const { data: categoriesData, isLoading: isCategoriesLoading } = useGetAllCategoriesQuery(undefined);
  const [createCategory, { isLoading: isCreatingCategory }] = useCreateCategoryMutation();
  const { data: allInstructorsData } = useGetAllInstructorsQuery({ limit: 100 });
  const { data: approvedInstructorsData } = useGetApprovedInstructorsPublicQuery();
  const { data: adminInstructorsData } = useGetUsersAdminQuery({ role: "instructor", limit: 100 });
  const { data: adminAdminsData } = useGetUsersAdminQuery({ role: "admin", limit: 50 });

  const instructors = useMemo(() => {
    const listA = allInstructorsData?.data || [];
    const listB = approvedInstructorsData?.data || [];
    const listC = adminInstructorsData?.data?.users || adminInstructorsData?.data || [];
    const listD = adminAdminsData?.data?.users || adminAdminsData?.data || [];
    const map = new Map();

    [...listA, ...listB, ...listC, ...listD].forEach((ins: any) => {
      if (ins && ins._id) {
        map.set(ins._id.toString(), {
          ...ins,
          _id: ins._id.toString(),
        });
      }
    });

    // Also include current course instructor if populated
    if (course?.instructorId && typeof course.instructorId === "object" && course.instructorId._id) {
      const cId = course.instructorId._id.toString();
      if (!map.has(cId)) {
        map.set(cId, { ...course.instructorId, _id: cId });
      }
    }

    // Also include any current co-instructors if populated
    if (Array.isArray(course?.instructorIds)) {
      course.instructorIds.forEach((ci: any) => {
        if (ci && typeof ci === "object" && ci._id) {
          const ciId = ci._id.toString();
          if (!map.has(ciId)) {
            map.set(ciId, { ...ci, _id: ciId });
          }
        }
      });
    }

    return Array.from(map.values());
  }, [allInstructorsData, approvedInstructorsData, adminInstructorsData, adminAdminsData, course]);

  const { isOpen, onOpen, onClose } = useDisclosure();
  const [newCategoryName, setNewCategoryName] = useState("");
  const [newCategoryDescription, setNewCategoryDescription] = useState("");

  const categories = useMemo(() => {
    // Check if categoriesData is the array, or has a 'data' property that is the array
    if (Array.isArray(categoriesData)) return categoriesData;
    if (categoriesData && Array.isArray(categoriesData.data)) return categoriesData.data;
    return [];
  }, [categoriesData]);

  const [updateCourse, { isLoading: isUpdating }] = useUpdateCourseMutation();
  const [thumbnailPreview, setThumbnailPreview] = useState("");
  const [thumbnailFile, setThumbnailFile] = useState<File | null>(null);
  const [isUploadingThumbnail, setIsUploadingThumbnail] = useState(false);
  const [isDraggingThumbnail, setIsDraggingThumbnail] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formData, setFormData] = useState({
    title: "",
    description: "",
    price: "",
    discountPrice: "",
    level: "Beginner",
    category: "",
    thumbnail: "",
    type: "recorded",
    duration: "",
    accessDuration: "lifetime",
    isRegistrationOpen: false,
    registrationDeadline: "",
    isPublished: true,
    instructorId: "",
    instructorIds: [] as string[],
    maxBatchSize: 15,
    nextBatchStartDate: "",
    batchSchedule: "",
    seatsLeft: "",
  });

  // Live preview of the discount the admin is about to save.
  const discountPercent = useMemo(() => {
    const { discountPercent: pct } = getCoursePricing({
      price: Number(formData.price),
      discountPrice: formData.discountPrice ? Number(formData.discountPrice) : null,
    });
    return pct > 0 ? pct : null;
  }, [formData.price, formData.discountPrice]);

  // Populate the form once the course record arrives.
  //
  // This effect intentionally depends on `course` ONLY. The category list is
  // resolved in a SEPARATE effect below: `categories` is a memoised array that
  // changes identity when the category request resolves (which normally happens
  // AFTER the course request). Depending on it here would re-run this effect
  // and `setFormData({...})` would silently wipe everything the admin typed in
  // the meantime.
  useEffect(() => {
    if (!course) return;

    const primaryInstId = course.instructorId?._id 
      ? course.instructorId._id.toString() 
      : course.instructorId ? course.instructorId.toString() : "";

    const extraInstIds = Array.isArray(course.instructorIds)
      ? course.instructorIds
          .map((inst: any) => (typeof inst === 'object' && inst?._id ? inst._id.toString() : inst?.toString()))
          .filter(Boolean)
      : [];

    const fallbackThumbnail =
      course.thumbnail ||
      course.image ||
      ""; // Removed robotic/python specific hardcoded logic based on IDs/Slugs to avoid inconsistent admin behavior.
        // If an image was missing in the DB, it should be empty in admin, not defaulting to a specific image not in the DB.

    setFormData({
      title: course.title || "",
      description: course.description || "",
      price: String(course.price || ""),
      discountPrice:
        course.discountPrice !== undefined && course.discountPrice !== null
          ? String(course.discountPrice)
          : "",
      level: course.level || "Beginner",
      category:
        typeof course.category === 'object' && course.category?._id
          ? course.category._id.toString()
          : String(course.category || ""),
      thumbnail: fallbackThumbnail,
      type: course.type || "recorded",
      duration: String(course.duration || ""),
      accessDuration: course.accessDuration || "lifetime",
      isRegistrationOpen: !!course.isRegistrationOpen,
      registrationDeadline: course.registrationDeadline ? new Date(course.registrationDeadline).toISOString().split('T')[0] : "",
      isPublished: course.isPublished ?? true,
      instructorId: primaryInstId,
      instructorIds: extraInstIds,
      maxBatchSize: course.maxBatchSize || 15,
      nextBatchStartDate: course.nextBatchStartDate || "",
      batchSchedule: course.batchSchedule || "",
      seatsLeft:
        course.seatsLeft !== undefined && course.seatsLeft !== null
          ? String(course.seatsLeft)
          : "",
    });
    setThumbnailPreview(fallbackThumbnail);
    setThumbnailFile(null);
  }, [course]);

  // Resolve the course's category to a concrete category `_id` once the
  // category list is available. This writes ONLY `formData.category`, so it can
  // never overwrite the rest of the form the admin is editing.
  useEffect(() => {
    if (!course) return;
    if (categories.length === 0) return;

    const rawCategory =
      typeof course.category === 'object' && course.category?._id
        ? course.category._id.toString()
        : String(course.category || "");
    if (!rawCategory) return;

    // Match category id, name or slug to an existing category _id
    const found = categories.find(
      (c: any) =>
        c._id === rawCategory ||
        c.name?.toLowerCase() === rawCategory.toLowerCase() ||
        c.slug === rawCategory
    );
    if (!found) return;

    setFormData((prev) =>
      prev.category === found._id ? prev : { ...prev, category: found._id }
    );
  }, [course, categories]);

  const handleThumbnailFileSelect = (file: File) => {
    if (!file.type.startsWith("image/")) {
      toast.error("Please select an image file");
      return;
    }

    if (file.size > 1024 * 1024) {
      toast.error("Image must be less than 1MB");
      return;
    }

    setThumbnailFile(file);

    const reader = new FileReader();
    reader.onload = (e) => setThumbnailPreview((e.target?.result as string) || "");
    reader.readAsDataURL(file);
  };

  const handleThumbnailUpload = async () => {
    if (!thumbnailFile || !courseId) return;

    setIsUploadingThumbnail(true);
    try {
      const body = new FormData();
      body.append("thumbnail", thumbnailFile);

      const response = await fetch(`${API_BASE_URL}/course/upload-thumbnail/${courseId}`, {
        method: "POST",
        body,
        credentials: "include",
      });

      const result = await response.json();
      if (!response.ok || !result.success) {
        toast.error(result?.message || "Failed to upload thumbnail");
        return;
      }

      setFormData((prev) => ({ ...prev, thumbnail: result.data.thumbnailUrl }));
      setThumbnailPreview(result.data.thumbnailUrl);
      setThumbnailFile(null);
      toast.success("Thumbnail uploaded successfully");
    } catch (error: any) {
      toast.error(error?.message || "Thumbnail upload failed");
    } finally {
      setIsUploadingThumbnail(false);
    }
  };

  const handleThumbnailDelete = async () => {
    if (!courseId || !formData.thumbnail) return;

    setIsUploadingThumbnail(true);
    try {
      const response = await fetch(`${API_BASE_URL}/course/delete-thumbnail/${courseId}`, {
        method: "DELETE",
        credentials: "include",
      });

      const result = await response.json();
      if (!response.ok || !result.success) {
        toast.error(result?.message || "Failed to delete thumbnail");
        return;
      }

      setFormData((prev) => ({ ...prev, thumbnail: "" }));
      setThumbnailPreview("");
      setThumbnailFile(null);
      toast.success("Thumbnail deleted");
    } catch (error: any) {
      toast.error(error?.message || "Failed to delete thumbnail");
    } finally {
      setIsUploadingThumbnail(false);
    }
  };

  const handleCreateCategory = async () => {
    if (!newCategoryName.trim()) {
      toast.error("Category name is required");
      return;
    }
    try {
      const result = await createCategory({
        name: newCategoryName,
        description: newCategoryDescription,
      }).unwrap();
      const newCategoryId = result.data?._id || result._id;
      setFormData({ ...formData, category: newCategoryId });
      setNewCategoryName("");
      setNewCategoryDescription("");
      onClose();
      toast.success("Category created successfully!");
    } catch (err: any) {
      toast.error(err?.data?.message || "Failed to create category");
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!courseId) return;

    const nextErrors: Record<string, string> = {};
    const priceValue = Number(formData.price);
    const discountValue = formData.discountPrice.trim()
      ? Number(formData.discountPrice)
      : null;

    if (formData.discountPrice.trim()) {
      const validation = validateDiscountPrice(priceValue, discountValue);
      if (!validation.valid) {
        nextErrors.discountPrice = validation.error || "Invalid discount price";
      }
    }

    if (Object.keys(nextErrors).length) {
      setErrors(nextErrors);
      return;
    }
    setErrors({});

    try {
      const payload = {
        id: courseId,
        ...formData,
        duration: formData.duration ? parseInt(formData.duration) : undefined,
        price: Number(formData.price),
        discountPrice:
          discountValue !== null && discountValue > 0 ? discountValue : undefined,
        registrationDeadline: formData.registrationDeadline || undefined,
        nextBatchStartDate: formData.nextBatchStartDate.trim() || null,
        batchSchedule: formData.batchSchedule.trim() || null,
        seatsLeft: formData.seatsLeft.trim() ? Number(formData.seatsLeft) : null,
      };

      await updateCourse(payload).unwrap();
      toast.success("Course updated successfully!");
      router.push("/admin/courses");
    } catch (error: any) {
      toast.error(`Failed to update course: ${error?.data?.message || error?.message}`);
    }
  };

  const handleChange = (
    e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>
  ) => {
    setFormData({ ...formData, [e.target.name]: e.target.value });
  };

  if (isFetching) {
    return (
      <div className="flex flex-col justify-center items-center h-[60vh]">
        <Spinner size="lg" label="Loading course details..." color="secondary" />
      </div>
    );
  }

  if (!courseId) {
    return (
      <div className="p-8 flex items-center justify-center min-h-[50vh]">
        <Card className="border-2 border-red-500 max-w-lg w-full shadow-xl">
          <CardBody className="p-10 text-center">
            <div className="w-16 h-16 bg-red-100 text-red-500 rounded-full flex items-center justify-center mx-auto mb-4">
              <FaTimes size={24} />
            </div>
            <h2 className="text-2xl font-bold text-gray-800 mb-2">Missing Course ID</h2>
            <Button color="primary" onPress={() => router.push("/admin/courses")} size="lg">
              Return to Courses
            </Button>
          </CardBody>
        </Card>
      </div>
    );
  }

  return (
    <div className="container mx-auto px-4 sm:px-6 lg:px-8 py-6 max-w-7xl">
      {/* Modern Header */}
      <div className="mb-8 bg-gradient-to-r from-teal-500 via-emerald-500 to-green-600 rounded-2xl p-8 text-white shadow-xl relative overflow-hidden">
        <div className="relative z-10">
          <Button
            variant="light"
            startContent={<FaArrowLeft />}
            onPress={() => router.push("/admin/courses")}
            className="mb-4 text-white/90 hover:bg-white/20"
          >
            Back to Courses
          </Button>
          <div className="flex items-center gap-4">
            <div className="bg-white/20 p-3 rounded-xl backdrop-blur-md">
              <FaBook className="text-3xl text-white" />
            </div>
            <div>
              <h1 className="text-3xl font-bold">Edit Course</h1>
              <p className="text-teal-100 mt-1">Updating content for "{formData.title || "Course"}"</p>
            </div>
          </div>
        </div>
        {/* Decorative Background Elements */}
        <div className="absolute top-0 right-0 -mr-10 -mt-10 w-40 h-40 rounded-full bg-white opacity-10 blur-2xl"></div>
        <div className="absolute bottom-0 left-0 -ml-10 -mb-10 w-40 h-40 rounded-full bg-white opacity-10 blur-2xl"></div>
      </div>

      <form onSubmit={handleSubmit} className="grid grid-cols-1 lg:grid-cols-3 gap-8">

        {/* Left Column: Main Content */}
        <div className="lg:col-span-2 space-y-6">

          {/* Basic Info Card */}
          <Card className="shadow-md border border-gray-100">
            <CardBody className="p-6">
              <h2 className="text-xl font-bold text-gray-800 mb-6 flex items-center gap-2">
                <FaInfoCircle className="text-teal-600" />
                Course Details
              </h2>
              <div className="space-y-6">
                <Input
                  label="Course Title"
                  name="title"
                  value={formData.title}
                  onChange={handleChange}
                  isRequired
                  variant="bordered"
                  startContent={<FaBook className="text-gray-400" />}
                />

                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-2">Description (Rich Text)</label>
                  <div className="border border-gray-200 rounded-xl overflow-hidden focus-within:ring-2 focus-within:ring-teal-500 transition-all">
                    <ReactQuill
                      value={formData.description}
                      onChange={(value) => setFormData({ ...formData, description: value })}
                      modules={{
                        toolbar: [
                          [{ header: [1, 2, 3, false] }],
                          ["bold", "italic", "underline", "strike"],
                          [{ color: [] }, { background: [] }],
                          [{ list: "ordered" }, { list: "bullet" }],
                          ["link", "image"],
                          ["clean"],
                        ],
                      }}
                      theme="snow"
                      className="bg-white min-h-[200px]"
                    />
                  </div>
                </div>
              </div>
            </CardBody>
          </Card>

          {/* Curriculum & Pricing */}
          <Card className="shadow-md border border-gray-100">
            <CardBody className="p-6">
              <h2 className="text-xl font-bold text-gray-800 mb-6 flex items-center gap-2">
                <FaTags className="text-emerald-600" />
                Pricing & Category
              </h2>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mb-6">
                <Input
                  type="number"
                  label="Price (BDT)"
                  name="price"
                  value={formData.price}
                  onChange={handleChange}
                  isRequired
                  variant="bordered"
                  startContent={<span className="text-gray-500 font-bold">৳</span>} // BDT Symbol
                />

                <Input
                  type="number"
                  label="Discount Price (BDT)"
                  name="discountPrice"
                  value={formData.discountPrice}
                  onChange={handleChange}
                  variant="bordered"
                  startContent={<span className="text-gray-500 font-bold">৳</span>}
                  description={
                    formData.discountPrice && formData.price
                      ? `Leave empty for no discount. Currently ${discountPercent ?? 0}% off.`
                      : "Leave empty for no discount."
                  }
                  isInvalid={!!errors.discountPrice}
                  errorMessage={errors.discountPrice}
                />

                <Input
                  type="number"
                  label="Duration (hours)"
                  name="duration"
                  value={formData.duration}
                  onChange={handleChange}
                  variant="bordered"
                  startContent={<FaClock className="text-gray-400" />}
                />
                <Select
                  label="Access Duration"
                  selectedKeys={new Set([formData.accessDuration])}
                  onSelectionChange={(keys) => {
                    const value = Array.from(keys)[0] as string;
                    setFormData({ ...formData, accessDuration: value });
                  }}
                  variant="bordered"
                  startContent={<FaCalendarAlt className="text-gray-400" />}
                >
                  {ACCESS_DURATIONS.map((duration) => (
                    <SelectItem key={duration}>
                      {duration === "lifetime" ? "Lifetime Access" : `${duration} Month${duration !== "1" ? "s" : ""}` }
                    </SelectItem>
                  ))}
                </Select>
              </div>

              <div className="grid grid-cols-1 gap-6 mb-6">
                <Select
                  label="Level"
                  selectedKeys={new Set([formData.level])}
                  onSelectionChange={(keys) => {
                    const value = Array.from(keys)[0] as string;
                    setFormData({ ...formData, level: value });
                  }}
                  variant="bordered"
                  startContent={<FaGraduationCap className="text-gray-400" />}
                >
                  <SelectItem key="Beginner" >Beginner</SelectItem>
                  <SelectItem key="Intermediate" >Intermediate</SelectItem>
                  <SelectItem key="Advanced" >Advanced</SelectItem>
                </Select>
              </div>

              <div className="flex gap-2 items-end">
                <Select
                  label="Category"
                  placeholder={isCategoriesLoading ? "Loading..." : "Select a category"}
                  selectedKeys={formData.category ? new Set([formData.category]) : new Set()}
                  onSelectionChange={(keys) => setFormData({ ...formData, category: Array.from(keys)[0] as string })}
                  variant="bordered"
                  className="flex-1"
                  isRequired
                  isLoading={isCategoriesLoading}
                  startContent={<FaTags className="text-gray-400" />}
                >
                  {categories.map((cat: any) => (
                    <SelectItem key={cat._id} value={cat._id}>{cat.name}</SelectItem>
                  ))}
                </Select>
                <Button
                  isIconOnly
                  color="secondary"
                  variant="flat"
                  onPress={onOpen}
                  className="min-w-[56px] min-h-[56px]"
                  title="Create new category"
                >
                  <FaPlus />
                </Button>
              </div>
            </CardBody>
          </Card>

        </div>

        {/* Right Column: Media, Settings, Actions */}
        <div className="space-y-6">

          {/* Media Card */}
          <Card className="shadow-md border border-gray-100">
            <CardBody className="p-6">
              <h2 className="text-xl font-bold text-gray-800 mb-6 flex items-center gap-2">
                <FaImage className="text-blue-600" />
                Course Media
              </h2>

              {formData.thumbnail ? (
                <div className="w-full aspect-video rounded-xl overflow-hidden border border-gray-200 mb-4 bg-gray-50 relative group">
                  <img src={resolveImageSrc(thumbnailPreview || formData.thumbnail)} alt="Thumbnail Preview" className="w-full h-full object-cover" />
                  <div className="absolute inset-0 bg-black/30 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center text-white text-xs">
                    Preview
                  </div>
                </div>
              ) : (
                <div className="w-full aspect-video rounded-xl border border-dashed border-gray-300 mb-4 bg-gray-50 flex items-center justify-center text-gray-400 flex-col gap-2">
                  <FaImage size={32} />
                  <span className="text-xs">No thumbnail provided</span>
                </div>
              )}

              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDraggingThumbnail(true);
                }}
                onDragLeave={() => setIsDraggingThumbnail(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setIsDraggingThumbnail(false);
                  const dropped = e.dataTransfer.files?.[0];
                  if (dropped) handleThumbnailFileSelect(dropped);
                }}
                className={`rounded-xl border-2 border-dashed p-4 text-center mb-4 transition-colors ${
                  isDraggingThumbnail ? "border-blue-500 bg-blue-50" : "border-gray-300 bg-gray-50"
                }`}
              >
                <FaCloudUploadAlt className="mx-auto mb-2 text-gray-500" size={22} />
                <p className="text-sm text-gray-700 mb-2">Drag and drop image here</p>
                <label>
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => {
                      const selected = e.target.files?.[0];
                      if (selected) handleThumbnailFileSelect(selected);
                    }}
                  />
                  <Button as="span" color="primary" variant="flat" size="sm" className="cursor-pointer">
                    Choose Image
                  </Button>
                </label>
              </div>

              {thumbnailFile && (
                <Button
                  color="warning"
                  variant="flat"
                  className="w-full mb-3"
                  onPress={handleThumbnailUpload}
                  isLoading={isUploadingThumbnail}
                >
                  Upload Selected Image
                </Button>
              )}

              {formData.thumbnail && !thumbnailFile && (
                <Button
                  color="danger"
                  variant="flat"
                  className="w-full mb-3"
                  startContent={<FaTrash />}
                  onPress={handleThumbnailDelete}
                  isLoading={isUploadingThumbnail}
                >
                  Delete Current Image
                </Button>
              )}

            </CardBody>
          </Card>

          {/* Settings Card */}
          <Card className="shadow-md border border-gray-100">
            <CardBody className="p-6">
              <h2 className="text-xl font-bold text-gray-800 mb-6 flex items-center gap-2">
                <FaVideo className="text-red-500" />
                Delivery Settings
              </h2>

              <div className="space-y-4">
                <Select label="Course Type" selectedKeys={new Set([formData.type])} onSelectionChange={(keys) => {
                  const value = Array.from(keys)[0] as string;
                  setFormData({ ...formData, type: value });
                }} variant="bordered" startContent={<FaVideo className="text-gray-400" />}>
                  <SelectItem key="live" >Live</SelectItem>
                  <SelectItem key="recorded" >Recorded</SelectItem>
                </Select>

                <div className="flex items-center justify-between p-3 bg-gray-50 rounded-lg border border-gray-200">
                  <div className="flex flex-col">
                    <span className="text-sm font-medium text-gray-700">Open Registration</span>
                    <span className="text-xs text-gray-500">Allow new students</span>
                  </div>
                  <Switch isSelected={!!formData.isRegistrationOpen} onValueChange={(isSelected) => setFormData({ ...formData, isRegistrationOpen: isSelected })} color="success" size="sm" />
                </div>

                <div className="flex items-center justify-between p-3 bg-gray-50 rounded-lg border border-gray-200">
                  <div className="flex flex-col">
                    <span className="text-sm font-medium text-gray-700">Publish Course</span>
                    <span className="text-xs text-gray-500">Visible to students</span>
                  </div>
                  <Switch isSelected={formData.isPublished} onValueChange={(isSelected) => setFormData({ ...formData, isPublished: isSelected })} color="primary" size="sm" />
                </div>

                <Input
                  label="Registration Deadline"
                  type="date"
                  name="registrationDeadline"
                  value={formData.registrationDeadline}
                  onChange={handleChange}
                  variant="bordered"
                  startContent={<FaCalendarAlt className="text-gray-400" />}
                  className={!formData.isRegistrationOpen ? "opacity-50 pointer-events-none" : ""}
                />
              </div>
            </CardBody>
          </Card>

          {/* Batches & Multi-Teacher Management */}
          <Card className="shadow-md border border-blue-100 bg-white">
            <CardBody className="p-6 space-y-4">
              <div className="flex items-center justify-between border-b pb-3">
                <div className="flex items-center gap-2">
                  <span className="p-2 bg-blue-100 text-blue-600 rounded-lg">
                    <FaUserTie className="w-4 h-4" />
                  </span>
                  <div>
                    <h3 className="text-base font-bold text-gray-900">Course Teachers & Batch Setup</h3>
                    <p className="text-xs text-gray-500">Assign lead instructor and co-instructors for 15-student micro batches</p>
                  </div>
                </div>
              </div>

              {/* Primary Instructor */}
              <div>
                <label className="text-xs font-bold text-gray-700 block mb-1">
                  Primary Lead Instructor
                </label>
                <Select
                  placeholder="Select Lead Instructor"
                  selectedKeys={formData.instructorId ? new Set([formData.instructorId]) : new Set([])}
                  onSelectionChange={(keys) => {
                    const val = Array.from(keys)[0] as string;
                    setFormData({ ...formData, instructorId: val });
                  }}
                  variant="bordered"
                  size="sm"
                >
                  {instructors.map((inst: any) => (
                    <SelectItem key={inst._id} textValue={inst.name || inst.email}>
                      <div className="flex items-center gap-2">
                        <Avatar src={inst.profileImage} name={inst.name} size="sm" className="w-5 h-5" />
                        <span className="text-xs font-semibold">{inst.name} ({inst.email})</span>
                      </div>
                    </SelectItem>
                  ))}
                </Select>
              </div>

              {/* Multi-Instructors for Batches */}
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs font-bold text-gray-700">
                    Assigned Teachers for Cohorts / Batches ({formData.instructorIds.length})
                  </label>
                  <span className="text-[11px] text-gray-400">Can manage student batches</span>
                </div>
                <div className="max-h-44 overflow-y-auto space-y-1.5 p-2.5 bg-gray-50 rounded-xl border border-gray-200">
                  {instructors.length === 0 ? (
                    <p className="text-xs text-gray-400 italic">No approved instructors found</p>
                  ) : (
                    instructors.map((inst: any) => {
                      const isSelected = formData.instructorIds.includes(inst._id);
                      return (
                        <div
                          key={inst._id}
                          onClick={() => {
                            const next = isSelected
                              ? formData.instructorIds.filter((id) => id !== inst._id)
                              : [...formData.instructorIds, inst._id];
                            setFormData({ ...formData, instructorIds: next });
                          }}
                          className={`flex items-center justify-between p-2 rounded-lg cursor-pointer transition-colors text-xs ${
                            isSelected
                              ? "bg-blue-100/70 border border-blue-300 font-bold text-blue-900"
                              : "bg-white border border-gray-100 hover:bg-gray-100 text-gray-700"
                          }`}
                        >
                          <div className="flex items-center gap-2">
                            <input
                              type="checkbox"
                              checked={isSelected}
                              readOnly
                              className="rounded text-blue-600 pointer-events-none"
                            />
                            <Avatar src={inst.profileImage} name={inst.name} size="sm" className="w-5 h-5" />
                            <span>{inst.name}</span>
                          </div>
                          <span className="text-[10px] text-gray-400 truncate max-w-[120px]">{inst.email}</span>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>

              {/* Max Batch Capacity */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t">
                <div>
                  <label className="text-xs font-bold text-gray-700 block mb-1">
                    Max Students Per Batch
                  </label>
                  <Input
                    type="number"
                    value={String(formData.maxBatchSize || 15)}
                    onChange={(e) => setFormData({ ...formData, maxBatchSize: Number(e.target.value) || 15 })}
                    size="sm"
                    variant="bordered"
                    description="Default rule: 15 students auto-batch"
                  />
                </div>

                <div className="flex items-end">
                  {courseId && (
                    <Button
                      color="secondary"
                      variant="flat"
                      className="w-full font-bold text-xs"
                      onPress={() => router.push(`/admin/batches?courseId=${courseId}`)}
                    >
                      Open Cohort Manager →
                    </Button>
                  )}
                </div>
              </div>

              {/* Manual Batch Schedule & Seats Left Override */}
              <div className="grid grid-cols-1 gap-3 pt-3 border-t">
                <Input
                  label="Next Batch Start Date"
                  name="nextBatchStartDate"
                  placeholder="e.g., 10 Jan 2027"
                  value={formData.nextBatchStartDate}
                  onChange={handleChange}
                  size="sm"
                  variant="bordered"
                  description="Shown on course page & checkout"
                />
                <Input
                  label="Class Days & Time"
                  name="batchSchedule"
                  placeholder="e.g., Fri & Sat • 8:00 PM – 9:00 PM"
                  value={formData.batchSchedule}
                  onChange={handleChange}
                  size="sm"
                  variant="bordered"
                />
                <Input
                  label="Seats Left (Manual Override)"
                  name="seatsLeft"
                  type="number"
                  placeholder="e.g., 8"
                  value={formData.seatsLeft}
                  onChange={handleChange}
                  size="sm"
                  variant="bordered"
                  description="Leave blank to compute automatically from maxBatchSize - enrolled"
                />
              </div>
            </CardBody>
          </Card>

          {/* Sticky Actions */}
          <div className="bg-white p-4 rounded-xl shadow-md border border-gray-100 sticky bottom-4 z-20">
            <Button
              type="submit"
              color="primary"
              size="lg"
              className="w-full mb-3 font-bold text-lg shadow-lg bg-gradient-to-r from-teal-600 to-green-600 border-none"
              startContent={<FaSave />}
              isLoading={isUpdating}
            >
              Update Course
            </Button>
            <Button
              variant="flat"
              color="danger"
              size="lg"
              onPress={() => router.push("/admin/courses")}
              className="w-full font-medium"
              startContent={<FaTimes />}
            >
              Cancel
            </Button>
          </div>

        </div>

      </form>

      {/* Create Category Modal */}
      <Modal isOpen={isOpen} onClose={onClose} size="md">
        <ModalContent>
          <ModalHeader className="text-xl font-bold text-gray-800">Create New Category</ModalHeader>
          <ModalBody>
            <Input
              label="Category Name"
              placeholder="e.g., Web Development"
              value={newCategoryName}
              onChange={(e) => setNewCategoryName(e.target.value)}
              isRequired
              variant="bordered"
            />
            <Input
              label="Description (Optional)"
              placeholder="Brief description of this category"
              value={newCategoryDescription}
              onChange={(e) => setNewCategoryDescription(e.target.value)}
              variant="bordered"
            />
          </ModalBody>
          <ModalFooter>
            <Button variant="flat" color="danger" onPress={onClose}>Cancel</Button>
            <Button color="primary" onPress={handleCreateCategory} isLoading={isCreatingCategory}>
              Create Category
            </Button>
          </ModalFooter>
        </ModalContent>
      </Modal>
    </div>
  );
}

export default function EditCoursePage() {
  return (
    <Suspense
      fallback={
        <div className="flex justify-center items-center h-screen">
          <Spinner size="lg" label="Loading..." />
        </div>
      }
    >
      <EditCourseContent />
    </Suspense>
  );
}
