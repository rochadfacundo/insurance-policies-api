
import * as dotenv from "dotenv";

dotenv.config({ path: ".env.scripts.backup" });
dotenv.config();

import * as fs from "fs";
import * as path from "path";

import { FirebaseConfig } from "../src/config/firebaseConfig";
import { FirestorePASRepository } from "../src/repositories/firestorePASRepository";
import { PAS } from "../src/models/pas";

// ============================================================
// MODELOS DE AUDITORÍA
// ============================================================

/**
 * Representa una persona cuya identidad y situación
 * comercial deben verificarse durante la auditoría.
 */
interface PersonaAuditoria {

    nombre: string;
    matricula: string | null;
    codigos: CodigoAuditoria[];
}

/**
 * Identifica un código comercial dentro de una aseguradora.
 */
interface CodigoAuditoria {

    aseguradoraId: string;
    codigo: string;
}

/**
 * Representa un productor informado por el catálogo
 * local de una compañía aseguradora.
 */
interface ProductorCatalogo {

    codigo: string | number;
    nombre: string;
    matricula?: string | number | null;
    estado_id?: string | number | null;
}

/**
 * Agrupa los productores disponibles en un catálogo local.
 */
interface CatalogoAuditoria {

    aseguradoraId: string;
    productores: ProductorCatalogo[];
}

// ============================================================
// CONFIGURACIÓN
// ============================================================

const PERSONAS: PersonaAuditoria[] = [
    {
        nombre: "JAVIER CARNEIRO",
        matricula: null,
        codigos: []
    },
    {
        nombre: "TAHIEL CARNEIRO",
        matricula: "96252",
        codigos: []
    },
    {
        nombre: "FLORENCIA CARNEIRO",
        matricula: "92893",
        codigos: []
    },
    {
        nombre: "RODOLFO CARNEIRO",
        matricula: "99907",
        codigos: []
    },
    {
        nombre: "MARIA AGUSTINA VASQUEZ",
        matricula: "108825",
        codigos: [
            {
                aseguradoraId: "atm",
                codigo: "14936"
            },
            {
                aseguradoraId: "federacion-patronal",
                codigo: "37380"
            },
            {
                aseguradoraId: "rio-uruguay",
                codigo: "17414"
            }
        ]
    }
];

// ============================================================
// NORMALIZACIÓN
// ============================================================

/**
 * Normaliza nombres para comparar registros provenientes
 * de distintas fuentes comerciales.
 */
function normalizarNombre(nombre: string): string {

    return nombre
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toUpperCase()
        .replace(/[^A-Z0-9\s]/g, " ")
        .replace(/\s+/g, " ")
        .trim();
}

/**
 * Detecta coincidencias por componentes del nombre,
 * independientemente de su orden.
 *
 * Los resultados representan candidatos de auditoría
 * y no confirmaciones definitivas de identidad.
 */
function coincideNombre(
    referencia: string,
    candidato: string
): boolean {

    const partesReferencia = normalizarNombre(referencia)
        .split(" ")
        .filter(Boolean);

    const partesCandidato = normalizarNombre(candidato)
        .split(" ")
        .filter(Boolean);

    if (
        partesReferencia.length < 2 ||
        partesCandidato.length < 2
    ) {
        return false;
    }

    return (
        partesReferencia.every(
            parte => partesCandidato.includes(parte)
        ) ||
        partesCandidato.every(
            parte => partesReferencia.includes(parte)
        )
    );
}

/**
 * Normaliza identificadores numéricos y textuales.
 */
function normalizarIdentificador(
    valor: string | number | null | undefined
): string | null {

    if (valor === null || valor === undefined) {
        return null;
    }

    return String(valor).trim() || null;
}

// ============================================================
// CATÁLOGOS DE ASEGURADORAS
// ============================================================

/**
 * Carga un catálogo local y verifica su estructura principal.
 */
function cargarCatalogo(
    aseguradoraId: string,
    rutaRelativa: string
): CatalogoAuditoria {

    const ruta = path.resolve(
        process.cwd(),
        rutaRelativa
    );

    if (!fs.existsSync(ruta)) {

        throw new Error(
            `No se encontró el catálogo: ${ruta}`
        );
    }

    const contenido: unknown = JSON.parse(
        fs.readFileSync(ruta, "utf8")
    );

    if (!Array.isArray(contenido)) {

        throw new Error(
            `Formato de catálogo inválido: ${ruta}`
        );
    }

    return {
        aseguradoraId,
        productores: contenido as ProductorCatalogo[]
    };
}

/**
 * Recupera los catálogos disponibles para verificar
 * identidades y códigos comerciales.
 */
function cargarCatalogos(): CatalogoAuditoria[] {

    return [
        cargarCatalogo(
            "mercantil-andina",
            "src/companias/mercantil/models/data/productoresMA.json"
        ),
        cargarCatalogo(
            "rio-uruguay",
            "src/companias/rus/data/productoresRus-matricula.json"
        )
    ];
}

// ============================================================
// BÚSQUEDA DE CÓDIGOS
// ============================================================

/**
 * Determina si un PAS posee un código comercial,
 * independientemente del estado registrado.
 */
function poseeCodigo(
    productor: PAS,
    referencia: CodigoAuditoria
): boolean {

    return productor.companias.some(
        compania =>
            compania.aseguradoraId ===
                referencia.aseguradoraId &&
            compania.codigos.some(
                codigo =>
                    codigo.trim() === referencia.codigo
            )
    );
}

/**
 * Recupera los titulares registrados en Firestore
 * para un código comercial específico.
 */
function buscarTitularidad(
    referencia: CodigoAuditoria,
    productores: PAS[]
) {

    return productores.flatMap(productor =>

        productor.companias
            .filter(
                compania =>
                    compania.aseguradoraId ===
                        referencia.aseguradoraId &&
                    compania.codigos.some(
                        codigo =>
                            codigo.trim() === referencia.codigo
                    )
            )
            .map(compania => ({
                id: productor.id,
                nombre: productor.nombre,
                matricula: productor.matricula,
                estadoPAS: productor.estado,
                estadoCodigo: compania.estado,
                ejecutivaId: productor.ejecutivaId
            }))
    );
}

// ============================================================
// AUDITORÍA INDIVIDUAL
// ============================================================

/**
 * Audita una persona mediante coincidencias por nombre,
 * matrícula y códigos comerciales.
 *
 * También verifica la titularidad de códigos adicionales
 * descubiertos en Firestore y en los catálogos locales.
 */
function auditarPersona(
    referencia: PersonaAuditoria,
    productores: PAS[],
    catalogos: CatalogoAuditoria[]
): void {

    console.log("\n========================================");
    console.log("PERSONA:", referencia.nombre);
    console.log("MATRÍCULA:", referencia.matricula);
    console.log("========================================");

    const codigosAuditados = new Map<
        string,
        CodigoAuditoria
    >();

    const matriculasCatalogos = new Set<string>();

    /**
     * Incorpora un código al índice de auditoría,
     * evitando consultas repetidas de titularidad.
     */
    const agregarCodigo = (
        referenciaCodigo: CodigoAuditoria
    ): void => {

        const clave =
            `${referenciaCodigo.aseguradoraId}:` +
            referenciaCodigo.codigo;

        codigosAuditados.set(
            clave,
            referenciaCodigo
        );
    };

    for (const codigo of referencia.codigos) {

        agregarCodigo(codigo);
    }

    // Cruce con los catálogos disponibles.
    for (const catalogo of catalogos) {

        const coincidencias = catalogo.productores
            .map(productor => {

                const codigo = normalizarIdentificador(
                    productor.codigo
                );

                const matricula = normalizarIdentificador(
                    productor.matricula
                );

                return {
                    nombre: productor.nombre,
                    codigo,
                    matricula,
                    estadoId: productor.estado_id ?? null,

                    coincideNombre: coincideNombre(
                        referencia.nombre,
                        productor.nombre
                    ),

                    coincideMatricula:
                        referencia.matricula !== null &&
                        referencia.matricula === matricula,

                    coincideCodigo: referencia.codigos.some(
                        registro =>
                            registro.aseguradoraId ===
                                catalogo.aseguradoraId &&
                            registro.codigo === codigo
                    )
                };
            })
            .filter(
                productor =>
                    productor.coincideNombre ||
                    productor.coincideMatricula ||
                    productor.coincideCodigo
            );

        console.log(
            `\nCATÁLOGO: ${catalogo.aseguradoraId}`
        );

        console.table(coincidencias);

        for (const coincidencia of coincidencias) {

            // Una coincidencia exclusiva por código
            // no permite confirmar la identidad del titular.
            if (
                coincidencia.matricula &&
                (
                    coincidencia.coincideNombre ||
                    coincidencia.coincideMatricula
                )
            ) {

                matriculasCatalogos.add(
                    coincidencia.matricula
                );
            }

            if (coincidencia.codigo) {

                agregarCodigo({
                    aseguradoraId: catalogo.aseguradoraId,
                    codigo: coincidencia.codigo
                });
            }
        }
    }

    // Cruce con los productores registrados en Firestore.
    const coincidenciasFirestore = productores.filter(
        productor => {

            const matricula = normalizarIdentificador(
                productor.matricula
            );

            return (
                coincideNombre(
                    referencia.nombre,
                    productor.nombre
                ) ||
                (
                    matricula !== null &&
                    (
                        matricula === referencia.matricula ||
                        matriculasCatalogos.has(matricula)
                    )
                ) ||
                referencia.codigos.some(
                    codigo => poseeCodigo(productor, codigo)
                )
            );
        }
    );

    console.log("\nCOINCIDENCIAS EN FIRESTORE:");

    console.dir(
        coincidenciasFirestore.map(productor => ({
            id: productor.id,
            nombre: productor.nombre,
            matricula: productor.matricula,
            estado: productor.estado,
            clasificacion: productor.clasificacion,
            vinculo: productor.vinculo,
            ejecutivaId: productor.ejecutivaId,
            tipoGestion: productor.tipoGestion,
            productorSuperiorId: productor.productorSuperiorId,

            companias: productor.companias.map(
                compania => ({
                    aseguradoraId: compania.aseguradoraId,
                    codigos: compania.codigos,
                    estado: compania.estado
                })
            ),

            otrasCompanias: productor.otrasCompanias
        })),
        { depth: null }
    );

    // Incorpora los códigos existentes en Firestore
    // para comprobar también su titularidad.
    for (const productor of coincidenciasFirestore) {

        for (const compania of productor.companias) {

            for (const codigo of compania.codigos) {

                agregarCodigo({
                    aseguradoraId: compania.aseguradoraId,
                    codigo: codigo.trim()
                });
            }
        }
    }

    for (const codigo of codigosAuditados.values()) {

        console.log(
            `\nTITULARIDAD: ${codigo.aseguradoraId}` +
            ` - ${codigo.codigo}`
        );

        console.table(
            buscarTitularidad(codigo, productores)
        );
    }
}

// ============================================================
// RELACIONES COMERCIALES
// ============================================================

/**
 * Detecta productores vinculados comercialmente con Carneiro.
 *
 * Busca referencias en nombres, vínculos, particularidades
 * y relaciones jerárquicas existentes.
 *
 * No expone el contenido completo de las particularidades,
 * evitando divulgar información personal innecesaria.
 */
function auditarRelaciones(
    productores: PAS[]
): void {

    const idsCarneiro = new Set(
        productores
            .filter(
                productor =>
                    normalizarNombre(productor.nombre)
                        .includes("CARNEIRO")
            )
            .map(productor => productor.id)
    );

    const relacionados = productores
        .map(productor => ({

            id: productor.id,
            nombre: productor.nombre,
            matricula: productor.matricula,
            vinculo: productor.vinculo,
            ejecutivaId: productor.ejecutivaId,
            tipoGestion: productor.tipoGestion,
            superiorId: productor.productorSuperiorId,

            coincideNombre: normalizarNombre(
                productor.nombre
            ).includes("CARNEIRO"),

            coincideVinculo: normalizarNombre(
                productor.vinculo ?? ""
            ).includes("CARNEIRO"),

            coincideParticularidades: normalizarNombre(
                productor.particularidades ?? ""
            ).includes("CARNEIRO"),

            coincideSuperior:
                productor.productorSuperiorId != null &&
                idsCarneiro.has(
                    productor.productorSuperiorId
                )
        }))
        .filter(
            productor =>
                productor.coincideNombre ||
                productor.coincideVinculo ||
                productor.coincideParticularidades ||
                productor.coincideSuperior
        );

    console.log("\n========================================");
    console.log("RELACIONES COMERCIALES CON CARNEIRO");
    console.log("========================================");

    console.table(relacionados);
}

// ============================================================
// EJECUCIÓN PRINCIPAL
// ============================================================

/**
 * Ejecuta la auditoría integral de Carneiro.
 *
 * Todas las operaciones son exclusivamente de lectura.
 * No modifica productores, códigos ni asignaciones.
 */
async function main(): Promise<void> {

    console.log("========================================");
    console.log("AUDITORÍA ORGANIZACIÓN CARNEIRO");
    console.log("MODO SOLO LECTURA");
    console.log("========================================");

    const firestore = FirebaseConfig.getFirestore();

    const repository = new FirestorePASRepository(
        firestore
    );

    const productores = await repository.obtenerTodos();

    const catalogos = cargarCatalogos();

    console.log("Total PAS:", productores.length);
    console.log("Personas auditadas:", PERSONAS.length);

    for (const catalogo of catalogos) {

        console.log(
            `Catálogo ${catalogo.aseguradoraId}:`,
            catalogo.productores.length
        );
    }

    for (const persona of PERSONAS) {

        auditarPersona(
            persona,
            productores,
            catalogos
        );
    }

    auditarRelaciones(productores);

    console.log("\n========================================");
    console.log("AUDITORÍA FINALIZADA");
    console.log("========================================");
    console.log("No se realizaron escrituras en Firestore.");
}

main().catch(error => {

    console.error(
        "Error durante la auditoría de Carneiro:",
        error
    );

    process.exitCode = 1;
});
