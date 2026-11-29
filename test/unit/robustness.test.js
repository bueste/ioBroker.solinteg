"use strict";

const { expect } = require("chai");
const { toRawValue } = require("../../lib/convert");
const { ModbusClient } = require("../../lib/modbusClient");
const { registersById } = require("../../lib/registers");

describe("write protection", () => {
    const soc = { type: "u16", scale: 0.1, min: 5, max: 100 };
    const mode = { type: "map", map: { 257: "General", 258: "Economic" } };

    it("rejects a boolean for a number, it would pass as 1", () => {
        expect(() => toRawValue(soc, true)).to.throw("not a number");
        expect(() => toRawValue(soc, NaN)).to.throw();
        expect(toRawValue(soc, 15)).to.equal(150);
    });

    it("accepts only listed modes", () => {
        expect(toRawValue(mode, 258)).to.equal(258);
        for (const value of [5, 70000, 257.5]) {
            expect(() => toRawValue(mode, value)).to.throw("allowed values");
        }
    });

    it("accepts only switch positions for switches", () => {
        expect(toRawValue({ type: "bool" }, true)).to.equal(true);
        expect(() => toRawValue({ type: "bool" }, 7)).to.throw();
    });

    it("never cuts a number to the size of the register", () => {
        expect(() => ModbusClient.encode(70000, "u16")).to.throw(
            "does not fit",
        );
        expect(() => ModbusClient.encode(-1, "u32")).to.throw("does not fit");
        expect(() => ModbusClient.encode(40000, "s16")).to.throw(
            "does not fit",
        );
        expect(ModbusClient.encode(-1, "s16")).to.deep.equal([0xffff]);
    });

    it("accepts the limits of every writable register", () => {
        for (const def of registersById.values()) {
            if (!def.write || def.type === "bool") {
                continue;
            }
            const values =
                def.type === "map"
                    ? Object.keys(def.map || {}).map(Number)
                    : [def.min, def.max];
            for (const value of values.filter((v) => typeof v === "number")) {
                expect(
                    () => ModbusClient.encode(toRawValue(def, value), def.type),
                    `${def.id} ${value}`,
                ).to.not.throw();
            }
        }
    });
});

describe("connection", () => {
    function client(connectTCP) {
        const calls = [];
        const modbus = new ModbusClient({ host: "x", port: 502, unitId: 1 });
        modbus.client = /** @type {any} */ ({
            setTimeout: () => calls.push("setTimeout"),
            setID: () => calls.push("setID"),
            connectTCP: async () => {
                calls.push("connect");
                await connectTCP(modbus);
            },
            close: () => calls.push("close"),
        });
        return { modbus, calls };
    }

    it("limits the connection attempt and releases a failed one", async () => {
        const { modbus, calls } = client(async () => {
            throw new Error("refused");
        });
        await modbus.connect().catch(() => {});
        expect(calls).to.deep.equal(["setTimeout", "connect", "close"]);
        expect(modbus.connected).to.equal(false);
    });

    it("stays closed if it is closed while connecting", async () => {
        const { modbus, calls } = client(async (m) => m.close());
        await modbus.connect();
        expect(modbus.connected).to.equal(false);
        expect(calls.filter((call) => call === "close")).to.have.lengthOf(2);
    });
});
