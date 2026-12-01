<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class CashRegisterAccount extends Model
{
    public $incrementing = false;

    protected $fillable = ['balance'];

    protected function casts(): array
    {
        return ['balance' => 'decimal:2'];
    }

    /**
     * The single cash account (id 1). Recreated if missing (e.g. lost in a backup import),
     * with its balance restored from the latest ledger entry.
     */
    public static function main(bool $lock = false): self
    {
        $query = static::query();
        if ($lock) {
            $query->lockForUpdate();
        }

        if ($account = $query->find(1)) {
            return $account;
        }

        $account = new static;
        $account->id = 1;
        $account->balance = CashRegisterTransaction::query()->latest('id')->value('balance_after') ?? 0;
        $account->save();

        return $lock ? static::query()->lockForUpdate()->findOrFail(1) : $account;
    }
}
