<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Dress;
use App\Models\DressImage;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Storage;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

class DressController extends Controller
{
    public function index(Request $request)
    {
        $query = Dress::with(['category', 'collection', 'designer', 'images', 'accessories'])->withCount(['bookings', 'visitsAsTried']);

        // Bookings include other brides' personal data: staff only (this route is also public for the website)
        if ($request->boolean('with_bookings') && auth('sanctum')->check()) {
            $query->with($this->bookingsWithClients());
        }
        // has_purchase: the dress cost is managed from its dress purchase (finance page)
        if (auth('sanctum')->check()) {
            $query->withExists('purchase as has_purchase');
        }

        // A bought dress still on its way is listed only where staff ask for it (dresses and finance pages)
        if (!(auth('sanctum')->check() && $request->boolean('include_unreceived'))) {
            $query->received();
        }

        if ($status = $request->input('status')) {
            $query->where('status', $status);
        }

        if ($categoryId = $request->input('category_id')) {
            $query->where('category_id', $categoryId);
        }

        if ($collectionId = $request->input('collection_id')) {
            $query->where('collection_id', $collectionId);
        }

        if ($search = $request->input('search')) {
            $cleanSearch = str_replace(['%', '_'], ['\\%', '\\_'], $search);
            $query->where(function ($q) use ($cleanSearch) {
                $q->where('name', 'like', "%{$cleanSearch}%")
                  ->orWhere('name_ar', 'like', "%{$cleanSearch}%")
                  ->orWhere('code', 'like', "%{$cleanSearch}%")
                  ->orWhereHas('designer', function ($dq) use ($cleanSearch) {
                      $dq->where('name', 'like', "%{$cleanSearch}%")
                         ->orWhere('name_ar', 'like', "%{$cleanSearch}%");
                  });
            });
        }

        // The website (guests) only ever sees dresses published on it
        if (!auth('sanctum')->check()) {
            $query->where('is_website_visible', true);
        } elseif ($request->has('is_website_visible')) {
            $query->where('is_website_visible', filter_var($request->input('is_website_visible'), FILTER_VALIDATE_BOOLEAN));
        }

        if ($request->has('is_best_seller')) {
            $query->where('is_best_seller', filter_var($request->input('is_best_seller'), FILTER_VALIDATE_BOOLEAN));
        }

        if ($request->boolean('best_sellers_only')) {
            $query->where('is_best_seller', true)->orderBy('best_seller_sort', 'asc')->orderBy('id', 'desc');
            if ($request->input('per_page') === 'all') {
                return response()->json($this->guestSafe($query->get()));
            }
            $perPage = min(max((int) $request->input('per_page', 50), 1), 1000);
            return response()->json($this->guestSafe($query->paginate($perPage)));
        }

        if ($request->input('per_page') === 'all') {
            return response()->json($this->guestSafe($query->latest()->get()));
        }

        $perPage = min(max((int) $request->input('per_page', 15), 1), 1000);
        return response()->json($this->guestSafe($query->latest()->paginate($perPage)));
    }

    public function store(Request $request): JsonResponse
    {
        if ($code = $request->input('code')) {
            $cleanCode = trim((string)$code);
            if ($cleanCode !== '') {
                // Automatically release code from SOFT-DELETED dresses only
                \Illuminate\Support\Facades\DB::table('dresses')
                    ->whereNotNull('deleted_at')
                    ->where(function($q) use ($cleanCode) {
                        $q->where('code', $cleanCode)
                          ->orWhereRaw('TRIM(code) = ?', [$cleanCode]);
                    })
                    ->update(['code' => null]);
            }
        }

        $validated = $request->validate([
            'code' => ['nullable', 'string', 'max:50', Rule::unique('dresses', 'code')->whereNull('deleted_at')],
            'name' => 'required|string|max:255',
            'name_ar' => 'nullable|string|max:255',
            'category_id' => 'required|exists:categories,id',
            'collection_id' => 'nullable|exists:collections,id',
            'designer_id' => 'required|exists:designers,id',
            'description' => 'nullable|string',
            'description_ar' => 'nullable|string',
            'purchase_price' => 'nullable|numeric|min:0',
            'purchase_date' => 'nullable|date',
            'rental_price' => 'nullable|numeric|min:0',
            'trying_fee' => 'nullable|numeric|min:0',
            'status' => 'nullable|in:available,out',
            'size' => 'nullable|string|max:50',
            'weight_from' => 'nullable|integer|min:0',
            'weight_to' => 'nullable|integer|min:0',
            'color' => 'nullable|string|max:50',
            'color_ar' => 'nullable|string|max:50',
            'fabric' => 'nullable|string|max:100',
            'fabric_ar' => 'nullable|string|max:100',
            'notes' => 'nullable|string',
            'accessories' => 'nullable|array',
            'new_collection' => 'nullable|boolean',
            'is_website_visible' => 'nullable|boolean',
            'is_best_seller' => 'nullable|boolean',
            'best_seller_sort' => 'nullable|integer',
            'awaiting_receipt' => 'nullable|boolean',
            'expected_receipt_date' => 'nullable|required_if_accepted:awaiting_receipt|date',
        ]);

        $dress = Dress::create($this->receiptState($validated));

        if ($request->has('accessories')) {
            foreach ($request->input('accessories') as $accName) {
                if (trim($accName)) {
                    $dress->accessories()->create([
                        'name' => trim($accName),
                        'quantity' => 1
                    ]);
                }
            }
        }



        return response()->json($dress->load(['category', 'collection', 'designer', 'images', 'accessories']), 201);
    }

    /**
     * A bought dress that has not reached the shop is kept out of the website, bookings and availability.
     * The expected date only means something while it is awaited; a dress with an active booking cannot be hidden.
     */
    private function receiptState(array $validated, ?Dress $dress = null): array
    {
        if (!array_key_exists('awaiting_receipt', $validated)) {
            return $validated;
        }
        if ($validated['awaiting_receipt']) {
            if ($dress && isset(Dress::openBookingStatuses()[$dress->id])) {
                throw ValidationException::withMessages(['awaiting_receipt' => 'هذا الفستان عليه حجز نشط، لا يمكن اعتباره غير مستلم']);
            }
        } else {
            $validated['expected_receipt_date'] = null;
        }

        return $validated;
    }

    /** Hide purchase cost and internal notes from website visitors */
    /**
     * Non-cancelled bookings in each dress slot with their bride. The bride's appended
     * attributes read her own bookings/visits/fittings, so those are eager-loaded too.
     */
    private function bookingsWithClients(): array
    {
        $load = fn($q) => $q->where('status', '!=', 'cancelled')
            ->with(['client', ...\App\Models\Client::appendedRelations('client')]);

        return ['bookings' => $load, 'secondBookings' => $load, 'thirdBookings' => $load];
    }

    /** Keep the relations loaded only for the appended attributes out of the JSON */
    private function hideClientAppendedRelations($dresses): void
    {
        foreach ($dresses as $dress) {
            foreach (['bookings', 'secondBookings', 'thirdBookings'] as $relation) {
                if ($dress->relationLoaded($relation)) {
                    $dress->$relation->each(fn($booking) => $booking->client?->hideAppendedRelations());
                }
            }
        }
    }

    private function guestSafe($result)
    {
        $items = $result instanceof \Illuminate\Pagination\AbstractPaginator ? $result->getCollection() : $result;
        $this->hideClientAppendedRelations($items);

        if (auth('sanctum')->check()) {
            return $result;
        }
        $items->each->makeHidden(['purchase_price', 'purchase_date', 'notes']);

        return $result;
    }

    public function show(Dress $dress)
    {
        if (!auth('sanctum')->check()) {
            abort_unless($dress->is_website_visible && !$dress->awaiting_receipt, 404);
            $dress->load(['category', 'collection', 'designer', 'images', 'accessories']);
            return response()->json($this->guestSafe(collect([$dress]))->first());
        }

        $dress->load([
            'category', 
            'collection',
            'designer', 
            'images', 
            'accessories', 
            ...$this->bookingsWithClients(),
        ]);
        $this->hideClientAppendedRelations(collect([$dress]));
        $dress->loadExists('purchase as has_purchase');

        return response()->json($dress);
    }

    public function update(Request $request, Dress $dress): JsonResponse
    {
        if ($code = $request->input('code')) {
            $cleanCode = trim((string)$code);
            if ($cleanCode !== '') {
                // Automatically release code from SOFT-DELETED dresses only
                \Illuminate\Support\Facades\DB::table('dresses')
                    ->whereNotNull('deleted_at')
                    ->where('id', '!=', $dress->id)
                    ->where(function($q) use ($cleanCode) {
                        $q->where('code', $cleanCode)
                          ->orWhereRaw('TRIM(code) = ?', [$cleanCode]);
                    })
                    ->update(['code' => null]);
            }
        }

        $validated = $request->validate([
            'code' => ['nullable', 'string', 'max:50', Rule::unique('dresses', 'code')->whereNull('deleted_at')->ignore($dress->id)],
            'name' => 'sometimes|required|string|max:255',
            'name_ar' => 'nullable|string|max:255',
            'category_id' => 'sometimes|required|exists:categories,id',
            'collection_id' => 'nullable|exists:collections,id',
            'designer_id' => 'sometimes|required|exists:designers,id',
            'description' => 'nullable|string',
            'description_ar' => 'nullable|string',
            'purchase_price' => 'nullable|numeric|min:0',
            'purchase_date' => 'nullable|date',
            'rental_price' => 'nullable|numeric|min:0',
            'trying_fee' => 'nullable|numeric|min:0',
            'status' => 'nullable|in:available,out',
            'size' => 'nullable|string|max:50',
            'weight_from' => 'nullable|integer|min:0',
            'weight_to' => 'nullable|integer|min:0',
            'color' => 'nullable|string|max:50',
            'color_ar' => 'nullable|string|max:50',
            'fabric' => 'nullable|string|max:100',
            'fabric_ar' => 'nullable|string|max:100',
            'notes' => 'nullable|string',
            'accessories' => 'nullable|array',
            'new_collection' => 'nullable|boolean',
            'is_website_visible' => 'nullable|boolean',
            'is_best_seller' => 'nullable|boolean',
            'best_seller_sort' => 'nullable|integer',
            'awaiting_receipt' => 'nullable|boolean',
            'expected_receipt_date' => 'nullable|required_if_accepted:awaiting_receipt|date',
        ]);

        // A recorded purchase owns the dress cost: change it from the dress purchase instead
        if ($dress->purchase()->exists()) {
            unset($validated['purchase_price'], $validated['purchase_date']);
        }

        $wasAwaiting = $dress->awaiting_receipt;
        $dress->update($this->receiptState($validated, $dress));
        // Received from the dress form: the purchase (if any) records the date too
        if ($wasAwaiting && !$dress->awaiting_receipt) {
            $dress->purchase()->whereNull('received_date')->update(['received_date' => now()->toDateString()]);
        }

        if ($request->has('accessories')) {
            $dress->accessories()->delete();
            foreach ($request->input('accessories') as $accName) {
                if (trim($accName)) {
                    $dress->accessories()->create([
                        'name' => trim($accName),
                        'quantity' => 1
                    ]);
                }
            }
        }

        return response()->json($dress->load(['category', 'collection', 'designer', 'accessories']));
    }

    public function destroy(Dress $dress): JsonResponse
    {
        $dress->code = null;
        $dress->save();
        $dress->delete();

        return response()->json(['message' => 'Dress deleted']);
    }

    /**
     * Upload up to 4 images/videos for a dress.
     * POST /api/dresses/{dress}/images
     * Body: multipart/form-data with field "images[]"
     */
    public function uploadImages(Request $request, Dress $dress): JsonResponse
    {
        $request->validate([
            'images' => 'required|array|max:4',
            'images.*' => [
                'required',
                'file',
                'max:51200',
                function ($attribute, $value, $fail) {
                    if (!$value || !$value->isValid()) {
                        $fail('الملف المرفوع غير صالح أو تجاوز الحد الأقصى المسموح.');
                        return;
                    }
                    $ext = strtolower($value->getClientOriginalExtension());
                    $allowed = ['jpg', 'jpeg', 'png', 'webp', 'mp4', 'mov', 'webm', 'avi', 'm4v', '3gp', '3gpp', 'mkv'];
                    // The stored extension comes from the content, so the content must be a picture or a video too
                    $mime = (string) $value->getMimeType();
                    $isMedia = (str_starts_with($mime, 'image/') && $mime !== 'image/svg+xml') || str_starts_with($mime, 'video/');
                    if (!in_array($ext, $allowed) || !$isMedia) {
                        $fail("صيغة الملف ({$ext}) غير مدعومة. الصيغ المتاحة: صور (JPG, PNG, WEBP) وفيديوهات (MP4, MOV, WEBM, AVI, M4V, 3GP).");
                    }
                }
            ],
        ], [
            'images.required' => 'يرجى اختيار ملف صورة أو فيديو واحد على الأقل.',
            'images.array' => 'صيغة البيانات غير صحيحة.',
            'images.max' => 'يمكنك رفع حتى 4 ملفات فقط.',
            'images.*.max' => 'حجم الملف يتجاوز الحد الأقصى المسموح (50 ميجابايت).',
        ]);

        $existing = $dress->images()->count();
        if ($existing >= 4) {
            return response()->json(['message' => 'الحد الأقصى للوسائط هو 4 لكل فستان'], 422);
        }

        // Ensure storage directory exists
        $storagePath = storage_path('app/public/dresses');
        if (!is_dir($storagePath)) {
            mkdir($storagePath, 0755, true);
        }

        $uploaded = [];
        $isFirst = $existing === 0;

        foreach ($request->file('images') as $index => $file) {
            if ($existing + $index >= 4) break;

            $path = $file->store('dresses', 'public');
            \App\Services\ImageOptimizer::optimize($path);

            // Ensure the file is readable
            $fullPath = storage_path('app/public/' . $path);
            if (file_exists($fullPath)) {
                @chmod($fullPath, 0644);
            }

            $image = $dress->images()->create([
                'image_path' => $path,
                'is_primary' => ($isFirst && $index === 0),
            ]);

            $uploaded[] = [
                'id' => $image->id,
                'url' => Storage::disk('public')->url($path),
                'is_primary' => $image->is_primary,
            ];
        }

        return response()->json(['images' => $uploaded], 201);
    }

    /**
     * Delete a single dress image or video.
     * DELETE /api/dresses/{dress}/images/{image}
     */
    public function deleteImage(Dress $dress, DressImage $image): JsonResponse
    {
        if ($image->dress_id !== $dress->id) {
            return response()->json(['message' => 'Not found'], 404);
        }

        Storage::disk('public')->delete($image->image_path);
        $image->delete();

        return response()->json(['message' => 'Image deleted']);
    }

    /**
     * PUT /api/dresses/{dress}/stage-action
     * Perform a dress lifecycle action: mark_booked, mark_out, mark_ready, cancel_booking
     */
    public function stageAction(Request $request, Dress $dress): JsonResponse
    {
        $action = $request->input('action');

        switch ($action) {
            case 'mark_booked':
                $dress->update(['status' => 'booked']);
                break;

            case 'mark_out':
                $dress->update(['status' => 'out']);
                break;

            case 'mark_ready':
                $dress->update(['status' => 'available']);
                break;

            case 'cancel_booking':
                $dress->update(['status' => 'available']);
                break;

            default:
                return response()->json(['message' => 'Unknown action'], 400);
        }

        // Compute lifecycle stage
        $stage = 'ready';
        if (in_array($dress->status, ['booked', 'out'])) {
            $stage = 'booked';
        }

        return response()->json([
            'message' => 'Action completed',
            'current_stage' => $stage,
            'status' => $dress->status,
        ]);
    }

    /**
     * Get public best seller dresses sorted manually.
     * GET /api/public/best-sellers
     */
    public function bestSellers(Request $request): JsonResponse
    {
        $dresses = Dress::where('is_best_seller', true)
            ->where('is_website_visible', true)
            ->received()
            ->with(['category', 'collection', 'designer', 'images'])
            ->orderBy('best_seller_sort', 'asc')
            ->orderBy('id', 'desc')
            ->get();

        return response()->json($this->guestSafe($dresses));
    }

    /**
     * Toggle a dress's best seller status.
     * PATCH /api/dresses/{dress}/best-seller
     */
    public function toggleBestSeller(Request $request, Dress $dress): JsonResponse
    {
        $newState = !$dress->is_best_seller;
        $dress->is_best_seller = $newState;

        if ($newState) {
            $maxSort = Dress::where('is_best_seller', true)->max('best_seller_sort') ?? 0;
            $dress->best_seller_sort = $maxSort + 1;
        } else {
            $dress->best_seller_sort = null;
        }

        $dress->save();

        return response()->json([
            'message' => $newState ? 'تمت إضافة الفستان إلى الأكثر طلباً بنجاح' : 'تمت إزالة الفستان من الأكثر طلباً',
            'is_best_seller' => $dress->is_best_seller,
            'best_seller_sort' => $dress->best_seller_sort,
            'dress' => $dress->load(['category', 'collection', 'designer', 'images', 'accessories']),
        ]);
    }

    /**
     * Reorder best seller dresses.
     * POST /api/dresses/best-sellers/reorder
     */
    public function reorderBestSellers(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'ids' => ['required', 'array', 'min:1'],
            'ids.*' => ['required', 'integer', 'exists:dresses,id'],
        ]);

        \Illuminate\Support\Facades\DB::transaction(function () use ($validated) {
            foreach ($validated['ids'] as $index => $id) {
                Dress::where('id', $id)->update([
                    'is_best_seller' => true,
                    'best_seller_sort' => $index + 1,
                ]);
            }
        });

        return response()->json([
            'message' => 'تم حفظ ترتيب الفساتين الأكثر طلباً بنجاح',
        ]);
    }
}
