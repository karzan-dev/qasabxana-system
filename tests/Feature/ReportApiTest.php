<?php

namespace Tests\Feature;

use App\Models\Category;
use App\Models\ExpenseCategory;
use App\Models\Permission;
use App\Models\Product;
use App\Models\Role;
use App\Models\Sale;
use App\Models\Unit;
use App\Models\User;
use Database\Seeders\RolePermissionSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Str;
use Tests\TestCase;

class ReportApiTest extends TestCase
{
    use RefreshDatabase;

    public function test_report_endpoints_are_authorized_and_return_for_all_modules(): void
    {
        $manager = $this->createUser('MANAGER');
        $this->actingAs($manager, 'sanctum');

        foreach ([
            'overview', 'sales', 'products', 'movements', 'damaged', 'purchases', 'suppliers',
            'supplier-payments', 'customers', 'customer-payments', 'expenses', 'returns',
            'cash', 'shifts', 'users', 'activity', 'categories', 'units',
        ] as $report) {
            $response = $this->getJson('/api/reports?report='.$report.'&range=today&sort_by=id&sort_direction=asc');
            $response->assertOk()->assertJsonPath('success', true);
            $this->get('/api/reports/export?report='.$report.'&range=today&language=ku')
                ->assertOk()->streamedContent();
        }

        $this->getJson('/api/reports?report=sales&sort_by=untrusted')->assertUnprocessable();
    }

    public function test_report_permissions_are_enforced_for_api_and_export(): void
    {
        $cashier = $this->createUser('CASHIER');
        $cashier->role->permissions()->detach(
            Permission::query()->where('name', 'reports.view')->value('id'),
        );
        $this->actingAs($cashier, 'sanctum');

        $this->getJson('/api/reports')->assertForbidden();
        $this->get('/api/reports/export?report=sales')->assertForbidden();
    }

    public function test_adding_a_deleted_products_barcode_brings_the_product_back(): void
    {
        $this->actingAs($this->createUser('ADMIN'), 'sanctum');
        $product = $this->createProduct();
        $payload = fn (string $name) => [
            'barcode' => $product->barcode, 'name_ku' => $name, 'category_id' => $product->category_id,
            'unit_id' => $product->unit_id, 'purchase_price' => 1, 'selling_price' => 2,
        ];

        $this->postJson('/api/products', $payload('Duplicate'))->assertUnprocessable()->assertJsonValidationErrors('barcode');
        $this->deleteJson("/api/products/{$product->id}")->assertOk();
        $this->postJson('/api/products', $payload('Back again'))->assertCreated()->assertJsonPath('data.id', $product->id);

        $this->assertSame(['ACTIVE', 'Back again'], [$product->fresh()->status, $product->fresh()->name_ku]);
    }

    public function test_top_products_rank_by_quantity_within_the_period(): void
    {
        $this->actingAs($this->createUser('MANAGER'), 'sanctum');
        $product = $this->createProduct();
        $other = $product->replicate()->fill(['barcode' => 'TOP-2', 'sku' => 'TOP-2']);
        $other->save();
        foreach ([[$product, 1], [$other, 3]] as [$item, $quantity]) {
            $this->postJson('/api/pos/complete-sale', [
                'items' => [['product_id' => $item->id, 'quantity' => $quantity, 'unit_price' => 10]],
                'payment_method' => 'CARD',
                'idempotency_key' => (string) Str::uuid(),
            ])->assertOk();
        }
        $top = fn (string $period) => $this->getJson("/api/reports?report=products&{$period}&sort_by=sold_quantity&sort_direction=desc&per_page=100")
            ->assertOk()->json('data.rows.data');

        $this->assertSame([$other->id, $product->id], array_column($top('range=week'), 'id'));
        \App\Models\Sale::query()->update(['created_at' => now()->subMonths(2)]);
        $this->assertEquals(0, $top('range=month')[0]['sold_quantity']);
        $this->assertEquals(3, $top('range=custom&start_date=2020-01-01&end_date=2037-12-31')[0]['sold_quantity']);
    }

    public function test_invoice_numbers_continue_after_a_deleted_sale(): void
    {
        $this->actingAs($this->createUser('MANAGER'), 'sanctum');
        $product = $this->createProduct();
        $sell = fn () => $this->postJson('/api/pos/complete-sale', [
            'items' => [['product_id' => $product->id, 'quantity' => 1, 'unit_price' => 10]],
            'payment_method' => 'CARD',
            'idempotency_key' => (string) Str::uuid(),
        ])->assertOk()->json('data.sale');

        $first = $sell();
        $sell();
        \App\Models\SaleItem::where('sale_id', $first['id'])->delete();
        \App\Models\Sale::whereKey($first['id'])->delete();

        $this->assertStringEndsWith('-003', $sell()['invoice_number']);
    }

    public function test_return_sale_search_can_filter_by_complete_date_range_and_barcode(): void
    {
        $manager = $this->createUser('MANAGER');
        $this->actingAs($manager, 'sanctum');
        $product = $this->createProduct();
        $saleId = $this->postJson('/api/pos/complete-sale', [
            'items' => [['product_id' => $product->id, 'quantity' => 1, 'unit_price' => 10]],
            'payment_method' => 'CARD',
            'idempotency_key' => (string) Str::uuid(),
        ])->assertOk()->json('data.sale.id');

        $today = now()->toDateString();
        $this->getJson('/api/sales/search?query='.urlencode($product->barcode).'&start_date='.$today.'&end_date='.$today)
            ->assertOk()
            ->assertJsonCount(1, 'data');

        \App\Models\SaleItem::where('sale_id', $saleId)->update(['scale_barcodes' => json_encode(['2100010012345'])]);
        $this->getJson('/api/sales/search?query=2100010012345')
            ->assertOk()
            ->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.id', $saleId);
        $this->getJson('/api/sales/search?query=2100010099999')->assertOk()->assertJsonCount(0, 'data');
        $this->getJson('/api/sales/search?start_date='.$today.'&end_date='.$today)
            ->assertOk()
            ->assertJsonCount(1, 'data');
        $this->getJson('/api/sales/search?query='.urlencode($product->barcode).'&start_date='.$today)
            ->assertUnprocessable();
        $this->getJson('/api/sales/search?query='.urlencode($product->barcode).'&start_date=2026-10-11&end_date=2026-10-10')
            ->assertUnprocessable();

        Sale::query()->whereKey($saleId)->update(['created_at' => now()->setTime(11, 59, 59)]);
        $this->getJson('/api/sales/search?query='.urlencode($product->barcode).'&start_date='.$today.'&end_date='.$today.'&time_period=morning')
            ->assertOk()->assertJsonCount(1, 'data');
        $this->getJson('/api/sales/search?query='.urlencode($product->barcode).'&start_date='.$today.'&end_date='.$today.'&time_period=noon')
            ->assertOk()->assertJsonCount(0, 'data');

        Sale::query()->whereKey($saleId)->update(['created_at' => now()->setTime(12, 0, 0)]);
        $this->getJson('/api/sales/search?query='.urlencode($product->barcode).'&start_date='.$today.'&end_date='.$today.'&time_period=morning')
            ->assertOk()->assertJsonCount(0, 'data');
        $this->getJson('/api/sales/search?query='.urlencode($product->barcode).'&start_date='.$today.'&end_date='.$today.'&time_period=noon')
            ->assertOk()->assertJsonCount(1, 'data');

        Sale::query()->whereKey($saleId)->update(['created_at' => now()->setTime(0, 0, 0)]);
        $this->getJson('/api/sales/search?query='.urlencode($product->barcode).'&start_date='.$today.'&end_date='.$today.'&time_period=midnight')
            ->assertOk()->assertJsonCount(1, 'data');
        $this->getJson('/api/sales/search?query='.urlencode($product->barcode).'&start_date='.$today.'&end_date='.$today.'&time_period=unknown')
            ->assertUnprocessable();
    }

    public function test_overview_uses_real_sales_returns_and_expenses_for_profit(): void
    {
        $manager = $this->createUser('MANAGER');
        $this->actingAs($manager, 'sanctum');
        $this->postJson('/api/cash-register/shifts/open', ['opening_balance' => '0.00'])->assertCreated();
        $product = $this->createProduct();

        $sale = $this->postJson('/api/pos/complete-sale', [
            'items' => [['product_id' => $product->id, 'quantity' => 2, 'unit_price' => 10]],
            'payment_method' => 'CASH',
            'cash_received' => '20.00',
            'idempotency_key' => (string) Str::uuid(),
        ])->assertOk()->json('data.sale');

        $this->postJson('/api/returns/process', [
            'sale_id' => $sale['id'],
            'items' => [['product_id' => $product->id, 'quantity' => 1]],
            'reason' => 'Test return',
            'idempotency_key' => (string) Str::uuid(),
        ])->assertOk();

        $expenseCategory = ExpenseCategory::create([
            'name_ku' => 'خەرجی',
            'name_en' => 'Expense',
            'name_ar' => 'مصروف',
        ]);
        $this->postJson('/api/expenses', [
            'category_id' => $expenseCategory->id,
            'amount' => '3.00',
            'date' => now()->toDateString(),
            'description' => 'Report test expense',
            'idempotency_key' => (string) Str::uuid(),
        ])->assertCreated();
        $this->assertDatabaseHas('expenses', [
            'description' => 'Report test expense',
        ]);

        $summary = $this->getJson('/api/reports?report=overview&range=today')
            ->assertOk()->json('data.summary');

        $this->assertArrayNotHasKey('tax', $summary);
        $this->assertEqualsWithDelta(3, (float) $summary['expenses'], 0.001);
        $this->assertEqualsWithDelta(10, (float) $summary['total_sales'], 0.001);
        $this->assertEqualsWithDelta(5, (float) $summary['cogs'], 0.001);
        $this->assertEqualsWithDelta(5, (float) $summary['gross_profit'], 0.001);
        $this->assertEqualsWithDelta(2, (float) $summary['net_profit'], 0.001);
        $this->assertEqualsWithDelta(10, (float) $summary['returns'], 0.001);
        $this->assertEqualsWithDelta(7, (float) $summary['cash_balance'], 0.001);

        $salesSummary = $this->getJson('/api/reports?report=sales&range=today')->assertOk()->json('data.summary');
        $this->assertEqualsWithDelta(10, (float) $salesSummary['net_sales'], 0.001);

        $salesRows = $this->getJson('/api/reports?report=sales&range=today&sort_by=total&sort_direction=desc')
            ->assertOk()->json('data.rows.data');
        $this->assertCount(1, $salesRows);
        $this->assertArrayNotHasKey('tax', $salesRows[0]);
        $this->assertEqualsWithDelta(20, (float) $salesRows[0]['total'], 0.001);
        $productRows = $this->getJson('/api/reports?report=products&range=today')
            ->assertOk()->json('data.rows.data');
        $this->assertCount(1, $productRows);
        $this->assertEqualsWithDelta(20, (float) $productRows[0]['sales_revenue'], 0.001);
        $returnRows = $this->getJson('/api/reports?report=returns&range=today')
            ->assertOk()->json('data.rows.data');
        $this->assertCount(1, $returnRows);

        $salesCsv = $this->get('/api/reports/export?report=sales&range=today&language=en')->assertOk()->streamedContent();
        $this->assertStringContainsString($sale['invoice_number'], $salesCsv);
        $this->assertStringNotContainsString('Tax', $salesCsv);

        $overviewCsv = $this->get('/api/reports/export?report=overview&range=today&language=en')->assertOk()->streamedContent();
        $this->assertStringContainsString('Net profit', $overviewCsv);
        $this->assertStringContainsString('Top products', $overviewCsv);
    }

    private function createUser(string $roleName): User
    {
        $role = Role::create([
            'name' => $roleName,
            'display_name_ku' => $roleName,
            'display_name_en' => $roleName,
            'display_name_ar' => $roleName,
        ]);
        $user = User::create([
            'name' => ucfirst(strtolower($roleName)),
            'username' => strtolower($roleName).'-report-test',
            'password' => 'Secure-Test-Password-123',
            'role_id' => $role->id,
            'status' => 'ACTIVE',
        ]);
        (new RolePermissionSeeder)->run();

        return $user->fresh('role.permissions');
    }

    private function createProduct(): Product
    {
        $category = Category::create([
            'name_ku' => 'کاڵا',
            'name_en' => 'Product',
            'name_ar' => 'المنتج',
        ]);
        $unit = Unit::create([
            'name_ku' => 'دانە',
            'name_en' => 'Piece',
            'name_ar' => 'قطعة',
            'short_code' => 'pcs',
        ]);

        return Product::create([
            'barcode' => 'REPORT-TEST-001',
            'sku' => 'REPORT-TEST-001',
            'name_ku' => 'کاڵای تاقیکردنەوە',
            'category_id' => $category->id,
            'unit_id' => $unit->id,
            'purchase_price' => 5,
            'selling_price' => 10,
            'quantity' => 10,
            'min_stock' => 1,
        ]);
    }
}
